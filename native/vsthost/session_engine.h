// Included after the existing VST host types. A persistent native transport and
// mixer; the pipe carries commands/assets, never the realtime audio stream.
#include "session_mixer.h"

constexpr int sessionBlock = 256;

struct SessionPlugin : IComponentHandler
{
	Plug plug;
	HostProcessData data;
	ParameterChanges input, output;
	EventList eventsIn, eventsOut;
	ProcessContext context {};
	std::string id, path, cid, state, initialState;
	uint32 latency {};
	bool liveEdits {false};
	std::atomic<int32> restartFlags {0};
	~SessionPlugin () { if(plug.controller) plug.controller->setComponentHandler(nullptr); plug.stop(); data.unprepare(); }
	tresult PLUGIN_API queryInterface (const TUID iid, void** object) override {
		if(FUnknownPrivate::iidEqual(iid,IComponentHandler::iid) || FUnknownPrivate::iidEqual(iid,FUnknown::iid)) { *object=static_cast<IComponentHandler*>(this); return kResultTrue; }
		*object=nullptr; return kNoInterface;
	}
	uint32 PLUGIN_API addRef () override { return 1000; }
	uint32 PLUGIN_API release () override { return 1000; }
	tresult PLUGIN_API beginEdit (ParamID) override { return kResultOk; }
	tresult PLUGIN_API endEdit (ParamID) override { return kResultOk; }
	tresult PLUGIN_API performEdit (ParamID id, ParamValue value) override { int32 q=0,p=0; if(auto* changes=input.addParameterData(id,q)) changes->addPoint(0,value,p); return kResultOk; }
	tresult PLUGIN_API restartComponent (int32 flags) override { restartFlags.fetch_or(flags); return kResultOk; }
	void refresh (double sr) {
		int32 flags=restartFlags.exchange(0);
		if(flags & kReloadComponent) throw std::runtime_error(plug.name+": requested a reload; restart playback");
		if(flags & (kLatencyChanged|kIoChanged)) { plug.stop(); data.unprepare(); start(sr); }
		if((flags & kParamValuesChanged) && plug.controller) for(int32 i=0;i<plug.controller->getParameterCount();i++) {
			ParameterInfo info{};
			if(plug.controller->getParameterInfo(i,info)==kResultOk) performEdit(info.id,plug.controller->getParamNormalized(info.id));
		}
	}
	void start (double sr) {
		std::string error;
		if(!plug.start(sr,sessionBlock,kRealtime,error)) throw std::runtime_error(error);
		data.prepare(*plug.component,sessionBlock,kSample32);
		if(data.numOutputs<1 || data.outputs[0].numChannels<1) throw std::runtime_error("The plug-in has no audio output");
		data.processMode=kRealtime; data.inputParameterChanges=&input; data.outputParameterChanges=&output;
		data.inputEvents=&eventsIn; data.outputEvents=&eventsOut; data.processContext=&context;
		latency=plug.processor->getLatencySamples();
		if(latency>sr*30) throw std::runtime_error("The plug-in reports more than 30 seconds of latency");
	}
	void load (const Json& p, double sr) {
		id=p["id"].str(); path=p["path"].str(); cid=p["cid"].str(); state=p["state"].str();
		std::string error;
		if(!plug.load(path,cid,error)) throw std::runtime_error(error);
		initialState=plug.getState();
		int32 count=plug.controller ? plug.controller->getParameterCount() : 0;
		input.setMaxParameters(count); output.setMaxParameters(count);
		if(plug.controller) plug.controller->setComponentHandler(this);
		if(!state.empty() && !plug.setState(state)) throw std::runtime_error("Invalid plug-in state");
		start(sr);
	}
	void restore (const std::string& s, double sr) {
		if(s==state) return;
		liveEdits=false;
		input.clearQueue();
		if(plug.getState()==s) { state=s; return; }
		plug.stop(); data.unprepare();
		if(!plug.setState(s.empty()?initialState:s)) throw std::runtime_error("Invalid plug-in state");
		state=s; start(sr);
	}
	void parameter (ParamID id, double value) {
		value=unit(value);
		// The editor owns its controller. Calling setParamNormalized here can do
		// GUI/state work (and request restarts) on the audio thread. Deliver the
		// normalized edit only through the processor's block parameter queue.
		liveEdits=true;
		int32 q=0,p=0; if(auto* changes=input.addParameterData(id,q)) changes->addPoint(0,value,p);
	}
	void editorState (const std::string& s, bool parametersOnly, double sr) {
		if(parametersOnly && liveEdits) {
			// Already applied by process(). Remember the persistence snapshot so
			// the renderer's subsequent mix update is also a no-op for this plug-in.
			state=s; liveEdits=false;
		} else restore(s,sr);
	}
	void process (float audio[2][sessionBlock], int n, double sr, double bpm, double time, bool playing) {
		for(int b=0;b<data.numInputs;b++) {
			auto& bus=data.inputs[b]; bus.silenceFlags=0;
			for(int c=0;c<bus.numChannels;c++) for(int i=0;i<n;i++)
				bus.channelBuffers32[c][i]=b==0 ? (bus.numChannels==1 ? (audio[0][i]+audio[1][i])*.5f : audio[std::min(c,1)][i]) : 0;
		}
		for(int b=0;b<data.numOutputs;b++) for(int c=0;c<data.outputs[b].numChannels;c++)
			std::fill_n(data.outputs[b].channelBuffers32[c],n,0.f);
		fillContext(context,sr,bpm,static_cast<int64>(time*sr));
		if(!playing) context.state &= ~ProcessContext::kPlaying;
		data.numSamples=n;
		output.clearQueue(); eventsOut.clear();
		if(plug.processor->process(data)!=kResultOk) throw std::runtime_error(plug.name+": processing failed");
		input.clearQueue();
		for(int c=0;c<2;c++) std::copy_n(data.outputs[0].channelBuffers32[std::min(c,data.outputs[0].numChannels-1)],n,audio[c]);
	}
};

struct SessionAsset { double sr {}; std::vector<std::vector<float>> channels; };

// Reads a clip off its take: the twin of lib/studio/dsp/clips.ts. Audio at the mix's own
// rate is copied sample for sample, the rest goes through a windowed sinc.
constexpr int sincTaps = 16, sincPhases = 512;
const std::vector<float>& sincTable () {
	static const std::vector<float> table=[] {
		std::vector<float> t(sincTaps*(sincPhases+1));
		for(int p=0;p<=sincPhases;p++) {
			double f=static_cast<double>(p)/sincPhases, sum=0, row[sincTaps];
			for(int k=0;k<sincTaps;k++) {
				double x=k-(sincTaps/2-1)-f, y=x/(sincTaps/2);
				double w=std::abs(y)>=1 ? 0 : .42+.5*std::cos(pi*y)+.08*std::cos(2*pi*y);
				row[k]=(x==0 ? 1 : std::sin(pi*x)/(pi*x))*w; sum+=row[k];
			}
			for(int k=0;k<sincTaps;k++) t[p*sincTaps+k]=static_cast<float>(row[k]/sum);
		}
		return t;
	}();
	return table;
}
/** A fade at x (0 to 1): straight at 0, rising sooner above and later below; .5 is equal power. */
inline double fadeShape (double x, double curve) { return curve==0 ? x : std::pow(x,std::pow(4.,-curve)); }

struct SessionClip {
	std::shared_ptr<SessionAsset> asset;
	double start {}, offset {}, length {}, rate {1}, gain {1}, pan {}, fadeIn {}, fadeOut {}, fadeInCurve {}, fadeOutCurve {};
	std::vector<std::pair<double,double>> silence;
	/** Adds n frames from timeline time t on. */
	void add (double t, int n, double sr, float* L, float* R) const {
		double u0=t-start;
		if(!asset) return;
		// The frames it covers, with room for rounding: a clip never gains or loses one at its edges.
		int first=static_cast<int>(std::clamp(std::ceil(-u0*sr-1e-3),0.,static_cast<double>(n))), last=static_cast<int>(std::clamp(std::ceil((length-u0)*sr-1e-3),0.,static_cast<double>(n)));
		if(first>=last) return;
		const auto& a=asset->channels[0]; const auto& b=asset->channels.size()>1 ? asset->channels[1] : a;
		int64 len=static_cast<int64>(a.size()); double step=rate*asset->sr/sr;
		bool plain=std::abs(step-1)<1e-9; int64 base=plain ? static_cast<int64>(studio::jsRound((offset+u0)*sr)) : 0;
		const float* tab=sincTable().data();
		double pa=(pan<=0 ? pan+1 : pan)*pi/2, ps=std::sin(pa), pc=std::cos(pa);
		for(int i=first;i<last;i++) {
			double u=u0+i/sr;
			double l=0, r=0;
			if(plain) {
				int64 k=base+i; if(k<0 || k>=len) continue;
				l=a[k]; r=b[k];
			} else {
				double pos=(offset+u*rate)*asset->sr; int64 k=static_cast<int64>(std::floor(pos));
				if(k<-1 || k>=len) continue;
				double place=(pos-k)*sincPhases; int cell=static_cast<int>(std::floor(place)); double f=place-cell;
				const float* row=tab+cell*sincTaps; int64 from=k-(sincTaps/2-1);
				for(int j=0;j<sincTaps;j++) { int64 x=from+j; if(x<0 || x>=len) continue; double w=row[j]*(1-f)+row[sincTaps+j]*f; l+=a[x]*w; r+=b[x]*w; }
			}
			double g=gain;
			if(fadeIn>0 && u<fadeIn) g*=fadeShape(unit(u/fadeIn),fadeInCurve);
			if(fadeOut>0 && u>length-fadeOut) g*=fadeShape(unit((length-u)/fadeOut),fadeOutCurve);
			if(!silence.empty()) {
				double comp=1;
				for(auto& span:silence) {
					double down=span.first<=0 ? 0 : unit((span.first+.005-u)/.01);
					double up=span.second>=length ? 0 : unit((u-(span.second-.005))/.01);
					comp=std::min(comp,std::max(down,up));
				}
				g*=comp;
			}
			l*=g; r*=g;
			if(pan<0) { l+=r*pc; r*=ps; } else if(pan>0) { r+=l*ps; l*=pc; }
			L[i]=static_cast<float>(L[i]+l); R[i]=static_cast<float>(R[i]+r);
		}
	}
};

/** A lane's audio and plug-ins, ahead of its strip in the mixer. */
struct SessionLane {
	std::string id;
	std::vector<SessionClip> clips;
	std::vector<std::unique_ptr<SessionPlugin>> plugins;
	/** Frames its plug-ins hold the audio back. */
	double latency {};
	float audio[2][sessionBlock] {};
};

struct SessionMixer {
	double sr {48000}, position {}, bpm {120}, ab {}, abTarget {}, end {}, loopStart {}, loopEnd {};
	double startedFrom {};
	int64 renderedFrames {};
	bool playing {false}, loop {false};
	std::map<std::string,std::shared_ptr<SessionAsset>> assets;
	std::vector<std::unique_ptr<SessionLane>> lanes;
	SessionClip reference;
	studio::MixEngine mix;
	explicit SessionMixer (double rate=48000) : sr(rate), mix(rate) { sincTable(); }
	SessionClip clip (const Json& c) {
		SessionClip out;
		auto it=assets.find(c["asset"].str());
		if(it==assets.end()) throw std::runtime_error("Audio asset missing");
		out.asset=it->second; out.start=c["start"].num(); out.offset=c["offset"].num(); out.length=c["length"].num();
		out.rate=c["rate"].num(1); out.gain=c["gain"].num(1); out.pan=std::clamp(c["pan"].num(),-1.,1.); out.fadeIn=c["fadeIn"].num(); out.fadeOut=c["fadeOut"].num();
		out.fadeInCurve=c["fadeInCurve"].num(); out.fadeOutCurve=c["fadeOutCurve"].num();
		for(auto& s:c["silence"].a) if(s.a.size()==2) out.silence.emplace_back(s.a[0].num(),s.a[1].num());
		return out;
	}
	void configure (const Json& p, bool timeline) {
		bpm=p["bpm"].num(120);
		std::vector<std::unique_ptr<SessionLane>> next;
		for(auto& t:p["tracks"].a) {
			std::unique_ptr<SessionLane> lane;
			for(auto& old:lanes) if(old && old->id==t["id"].str()) { lane=std::move(old); break; }
			if(!lane) { lane=std::make_unique<SessionLane>(); lane->id=t["id"].str(); }
			std::vector<std::unique_ptr<SessionPlugin>> chain;
			lane->latency=0;
			for(auto& spec:t["plugins"].a) {
				if(spec["bypass"].b) continue;
				std::unique_ptr<SessionPlugin> plugin;
				for(auto& old:lane->plugins) if(old && old->id==spec["id"].str() && old->path==spec["path"].str() && old->cid==spec["cid"].str()) { plugin=std::move(old); break; }
				if(!plugin) { plugin=std::make_unique<SessionPlugin>(); plugin->load(spec,sr); }
				else plugin->restore(spec["state"].str(),sr);
				lane->latency+=plugin->latency;
				chain.push_back(std::move(plugin));
			}
			lane->plugins=std::move(chain);
			if(timeline) { lane->clips.clear(); for(auto& c:t["clips"].a) lane->clips.push_back(clip(c)); }
			next.push_back(std::move(lane));
		}
		lanes=std::move(next);
		mix.configure(p,p["tracks"]);
		if(timeline) {
			reference=p["reference"].kind==Json::Obj ? clip(p["reference"]) : SessionClip{};
			end=p["end"].num(); loopStart=p["loop"]["start"].num(); loopEnd=p["loop"]["end"].num();
			loop=p["loop"].kind==Json::Obj && loopEnd-loopStart>.05;
			// Retain only the assets used by the current arrangement.
			for(auto it=assets.begin();it!=assets.end();) { if(it->second.use_count()==1) it=assets.erase(it); else ++it; }
		}
	}
	void edit (const Json& cmd) {
		for(auto& lane:lanes) for(auto& p:lane->plugins) if(p->id==cmd["pluginId"].str()) {
			bool target=cmd["lanes"].a.empty(); for(auto& id:cmd["lanes"].a) target |= id.str()==lane->id;
			if(!target) continue;
			if(cmd["op"].str()=="parameter") p->parameter(static_cast<ParamID>(cmd["param"].num()),cmd["value"].num());
			else p->editorState(cmd["state"].str(),cmd["parametersOnly"].b,sr);
			lane->latency=0; for(auto& plugin:lane->plugins) lane->latency+=plugin->latency;
		}
	}
	double timelineTime (double t) const { return loop && t>=loopEnd ? loopStart+std::fmod(t-loopStart,loopEnd-loopStart) : t; }
	/** Reads n frames of a set of clips from t on, round the loop when it comes to it. */
	template <typename Each> void around (double t, int n, Each each) const {
		for(int at=0;at<n;) {
			double from=timelineTime(t+at/sr); int k=n-at;
			if(loop && from<loopEnd) k=std::min(k,std::max(1,static_cast<int>(std::ceil((loopEnd-from)*sr-1e-6))));
			each(from,k,at); at+=k;
		}
	}
	void render (float* output, int n) {
		for(auto& lane:lanes) {
			lane->latency=0; for(auto& p:lane->plugins) { p->refresh(sr); lane->latency+=p->latency; }
			auto& audio=lane->audio;
			std::fill_n(audio[0],n,0.f); std::fill_n(audio[1],n,0.f);
			const auto* strip=stripOf(lane->id);
			double t=position+(lane->latency+(strip ? strip->depth : 0))/sr;
			around(t,n,[&](double from, int k, int at) { for(auto& c:lane->clips) c.add(from,k,sr,audio[0]+at,audio[1]+at); });
			for(auto& p:lane->plugins) { p->process(audio,n,sr,bpm,timelineTime(t),playing); t-=p->latency/sr; }
		}
		mix.loopStart=loop ? loopStart : 0; mix.loopEnd=loop ? loopEnd : 0;
		mix.ab=ab; mix.abTo=abTarget;
		bool original=ab>1e-6 || abTarget>0;
		for(int at=0;at<n;at+=studio::blockFrames) {
			int k=std::min(studio::blockFrames,n-at); float out[2][studio::blockFrames];
			for(auto& lane:lanes) if(auto* strip=stripOf(lane->id)) { std::copy_n(lane->audio[0]+at,k,strip->L); std::copy_n(lane->audio[1]+at,k,strip->R); }
			std::fill_n(mix.refL,k,0.f); std::fill_n(mix.refR,k,0.f);
			if(original) around(position+at/sr,k,[&](double from, int c, int i) { reference.add(from,c,sr,mix.refL+i,mix.refR+i); });
			mix.block(out[0],out[1],k,position+at/sr);
			for(int i=0;i<k;i++) for(int c=0;c<2;c++) { float v=out[c][i]; output[2*(at+i)+c]=std::isfinite(v)?v:0; }
		}
		ab=mix.ab;
		position=timelineTime(position+n/sr);
		renderedFrames+=n;
	}
	studio::Strip* stripOf (const std::string& id) { for(auto& s:mix.lanes) if(s->id==id) return s.get(); return nullptr; }
	void seek (double from) {
		double warm=mix.latency;
		for(auto& lane:lanes) {
			for(auto& p:lane->plugins) { p->plug.stop(); p->data.unprepare(); p->start(sr); }
			auto* strip=stripOf(lane->id); warm=std::max(warm,lane->latency+(strip ? strip->depth : 0));
		}
		mix.clear();
		int frames=static_cast<int>(std::ceil(warm/studio::blockFrames))*studio::blockFrames; position=from-frames/sr;
		bool looped=loop; loop=false;
		float scratch[sessionBlock*2];
		while(frames>0) { int n=std::min(frames,sessionBlock); render(scratch,n); frames-=n; }
		loop=looped; mix.meters();
		position=startedFrom=from; renderedFrames=0;
	}
	/** The effect being looked at, before and after: its newest samples as 16-bit base64. */
	std::string scope () {
		if(mix.scope.empty()) return "";
		std::string out=",\"scope\":{\"id\":"+jsonStr(mix.scope);
		for(int side=0;side<2;side++) {
			std::vector<int16_t> v(studio::scopeSize); const float* from=side ? mix.scopeOut : mix.scopeIn;
			for(int i=0;i<studio::scopeSize;i++) v[i]=static_cast<int16_t>(std::clamp(from[(mix.scopeAt+i)&(studio::scopeSize-1)]*32767.f,-32767.f,32767.f));
			out+=std::string(side ? ",\"out\":\"" : ",\"in\":\"")+b64encode(std::vector<uint8_t>(reinterpret_cast<const uint8_t*>(v.data()),reinterpret_cast<const uint8_t*>(v.data()+v.size())))+"\"";
		}
		return out+"}";
	}
};

struct SessionDevice {
	IMMDeviceEnumerator* enumerator {};
	IMMDevice* device {};
	IAudioClient* client {};
	IAudioRenderClient* render {};
	HANDLE event {CreateEventW(nullptr,FALSE,FALSE,nullptr)};
	UINT32 frames {};
	~SessionDevice () { if(client) client->Stop(); if(render) render->Release(); if(client) client->Release(); if(device) device->Release(); if(enumerator) enumerator->Release(); CloseHandle(event); }
	void check (HRESULT hr) { if(FAILED(hr)) throw std::runtime_error("Windows audio device failed ("+std::to_string(static_cast<unsigned long>(hr))+")"); }
	void open () {
		check(CoCreateInstance(__uuidof(MMDeviceEnumerator),nullptr,CLSCTX_ALL,__uuidof(IMMDeviceEnumerator),reinterpret_cast<void**>(&enumerator)));
		check(enumerator->GetDefaultAudioEndpoint(eRender,eMultimedia,&device));
		check(device->Activate(__uuidof(IAudioClient),CLSCTX_ALL,nullptr,reinterpret_cast<void**>(&client)));
		WAVEFORMATEX format {}; format.wFormatTag=WAVE_FORMAT_IEEE_FLOAT; format.nChannels=2; format.nSamplesPerSec=48000;
		format.wBitsPerSample=32; format.nBlockAlign=8; format.nAvgBytesPerSec=384000;
		check(client->Initialize(AUDCLNT_SHAREMODE_SHARED,AUDCLNT_STREAMFLAGS_EVENTCALLBACK|AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM|AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY,200000,0,&format,nullptr));
		check(client->SetEventHandle(event)); check(client->GetBufferSize(&frames));
		check(client->GetService(__uuidof(IAudioRenderClient),reinterpret_cast<void**>(&render)));
	}
	void stop () { if(client) { check(client->Stop()); check(client->Reset()); } }
	void fill (SessionMixer& mixer) {
		UINT32 padding=0; check(client->GetCurrentPadding(&padding)); UINT32 count=frames-padding;
		if(!count) return;
		BYTE* raw=nullptr; check(render->GetBuffer(count,&raw));
		try { for(UINT32 at=0;at<count;) { int n=std::min<int>(sessionBlock,count-at); mixer.render(reinterpret_cast<float*>(raw)+at*2,n); at+=n; } }
		catch(...) { render->ReleaseBuffer(count,AUDCLNT_BUFFERFLAGS_SILENT); throw; }
		check(render->ReleaseBuffer(count,0));
	}
};

struct SessionCommand { Json json; std::shared_ptr<SessionAsset> asset; };

struct SessionEvents {
	std::mutex lock;
	std::condition_variable changed;
	std::deque<std::string> queue;
	bool stopping {false};
	std::thread writer;
	SessionEvents () : writer([this] {
		for(;;) {
			std::string message;
			{ std::unique_lock<std::mutex> guard(lock); changed.wait(guard,[this]{return stopping || !queue.empty();});
				if(queue.empty()) return; message=std::move(queue.front()); queue.pop_front(); }
			sendLine(message);
		}
	}) {}
	void send (std::string message, bool position=false) {
		{ std::lock_guard<std::mutex> guard(lock); if(position && queue.size()>8) return; queue.push_back(std::move(message)); }
		changed.notify_one();
	}
	~SessionEvents () { { std::lock_guard<std::mutex> guard(lock); stopping=true; } changed.notify_one(); writer.join(); }
};

struct AudioScheduling {
	HMODULE library {LoadLibraryW(L"avrt.dll")};
	HANDLE task {};
	AudioScheduling () {
		if(!library) return;
		auto set=reinterpret_cast<decltype(&AvSetMmThreadCharacteristicsW)>(GetProcAddress(library,"AvSetMmThreadCharacteristicsW"));
		auto priority=reinterpret_cast<decltype(&AvSetMmThreadPriority)>(GetProcAddress(library,"AvSetMmThreadPriority"));
		DWORD index=0; if(set) task=set(L"Audio",&index); if(task && priority) priority(task,AVRT_PRIORITY_HIGH);
	}
	~AudioScheduling () {
		if(library) { auto revert=reinterpret_cast<decltype(&AvRevertMmThreadCharacteristics)>(GetProcAddress(library,"AvRevertMmThreadCharacteristics")); if(task && revert) revert(task); FreeLibrary(library); }
	}
};

std::shared_ptr<SessionAsset> readSessionAsset (const Json& head) {
	int channels=static_cast<int>(head["channels"].num());
	int64 frames=static_cast<int64>(head["frames"].num());
	if(channels<1 || channels>2 || frames<1 || frames>48000LL*60*60) throw std::runtime_error("Invalid audio asset size");
	auto asset=std::make_shared<SessionAsset>(); asset->sr=head["sampleRate"].num();
	if(asset->sr<8000 || asset->sr>384000) throw std::runtime_error("Invalid audio asset sample rate");
	asset->channels.resize(channels);
	for(auto& c:asset->channels) { c.resize(static_cast<size_t>(frames)); if(!readExact(c.data(),c.size()*sizeof(float))) throw std::runtime_error("Audio asset cut short"); }
	return asset;
}

// Export shares the native mixer, including its built-in effects and VST chain,
// so a Windows bounce matches what was monitored. No audio device is opened.
int runSessionRender () {
	try {
		std::map<std::string,std::shared_ptr<SessionAsset>> assets;
		std::string line; Json head;
		for(;;) {
			head=Json{};
			if(!readLine(line) || !parseJson(line,head)) throw std::runtime_error("Incomplete render request");
			if(head["op"].str()!="asset") break;
			assets[head["id"].str()]=readSessionAsset(head);
		}
		double rate=head["sampleRate"].num(48000);
		if(rate<8000 || rate>192000) throw std::runtime_error("Unsupported render sample rate");
		SessionMixer mixer(rate); mixer.assets=std::move(assets); mixer.configure(head["project"],true);
		mixer.loop=false; mixer.playing=true; mixer.seek(std::max(0.,head["project"]["from"].num()));
		int64 frames=static_cast<int64>(std::ceil(head["duration"].num()*rate));
		if(frames<=0 || frames>rate*60*60) throw std::runtime_error("Invalid render duration");
		std::vector<float> left(static_cast<size_t>(frames)), right(static_cast<size_t>(frames));
		float block[sessionBlock*2];
		for(int64 at=0;at<frames;) {
			int n=static_cast<int>(std::min<int64>(sessionBlock,frames-at)); mixer.render(block,n);
			for(int i=0;i<n;i++) { left[at+i]=block[i*2]; right[at+i]=block[i*2+1]; } at+=n;
		}
		sendLine("{\"ok\":true,\"channels\":2,\"frames\":"+std::to_string(frames)+"}");
		fwrite(left.data(),sizeof(float),left.size(),gOut); fwrite(right.data(),sizeof(float),right.size(),gOut); fflush(gOut);
		return 0;
	} catch(const std::exception& error) { sendLine("{\"ok\":false,\"error\":"+jsonStr(error.what())+"}"); return 1; }
}

int runSession () {
	SessionMixer mixer;
	SessionDevice device;
	SessionEvents events;
	HANDLE changed=CreateEventW(nullptr,FALSE,FALSE,nullptr);
	std::mutex mutex;
	std::vector<SessionCommand> commands;
	std::atomic<bool> eof {false};
	std::thread reader([&] {
		std::string line;
		try {
		while(readLine(line)) {
			SessionCommand command;
			if(!parseJson(line,command.json)) break;
			if(command.json["op"].str()=="asset") {
				command.asset=readSessionAsset(command.json);
			}
			{ std::lock_guard<std::mutex> lock(mutex); commands.push_back(std::move(command)); }
			SetEvent(changed);
		}
		} catch(const std::exception& error) { sendLine("{\"type\":\"error\",\"error\":"+jsonStr(error.what())+"}"); }
		eof=true; SetEvent(changed);
	});
	// Fatal errors terminate the helper, including a reader blocked on stdin.
	try {
		device.open(); events.send("{\"type\":\"ready\"}");
		AudioScheduling scheduling;
		HANDLE waits[2] {changed,device.event}; DWORD lastStatus=0;
		for(;;) {
			WaitForMultipleObjects(2,waits,FALSE,50);
			MSG message;
			while(PeekMessageW(&message,nullptr,0,0,PM_REMOVE)) { TranslateMessage(&message); DispatchMessageW(&message); }
			if(eof) break;
			std::vector<SessionCommand> work;
			{ std::lock_guard<std::mutex> lock(mutex); work.swap(commands); }
			for(auto& command:work) {
				// A burst of control messages must not drain the device buffer while
				// we wait to reach the end of the batch.
				if(mixer.playing) device.fill(mixer);
				auto& c=command.json; auto op=c["op"].str();
				if(op=="asset") mixer.assets[c["id"].str()]=std::move(command.asset);
				else if(op=="play") {
					device.stop(); mixer.playing=false; mixer.configure(c["project"],true);
					mixer.ab=mixer.abTarget=c["ab"].str()=="ref"?1:0;
					mixer.seek(c["from"].num()); mixer.playing=true; device.fill(mixer); device.check(device.client->Start());
				}
				else if(op=="mix") mixer.configure(c["project"],false);
				else if(op=="parameter" || op=="state") mixer.edit(c);
				else if(op=="ab") mixer.abTarget=c["value"].str()=="ref"?1:0;
				else if(op=="pause") { device.stop(); mixer.playing=false; }
				else if(op=="close") { device.stop(); mixer.playing=false; sendLine("{\"type\":\"closed\"}"); TerminateProcess(GetCurrentProcess(),0); }
				events.send("{\"type\":\"ack\",\"request\":"+std::to_string(static_cast<int64>(c["request"].num()))+"}");
			}
			if(mixer.playing) {
				device.fill(mixer);
				if(GetTickCount()-lastStatus>=50) {
					lastStatus=GetTickCount(); UINT32 pending=0; device.check(device.client->GetCurrentPadding(&pending));
					double pos=mixer.timelineTime(mixer.startedFrom+std::max<int64>(0,mixer.renderedFrames-pending)/mixer.sr);
					events.send("{\"type\":\"position\",\"position\":"+std::to_string(std::max(0.,pos))+",\"meters\":"+mixer.mix.meters()+mixer.scope()+"}",true);
				}
			}
		}
	}
	catch(const std::exception& error) { sendLine("{\"type\":\"error\",\"error\":"+jsonStr(error.what())+"}"); TerminateProcess(GetCurrentProcess(),1); }
	reader.join(); CloseHandle(changed);
	return 0;
}
