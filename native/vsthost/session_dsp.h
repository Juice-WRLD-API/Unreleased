// What a lane had before Studio's mixer, kept as it was so older projects sound the same:
// the one-knob chain, the shared echo, reverb and chorus, and the mix's safety limiter.
// The twin of src/renderer/src/lib/studio/dsp/legacy.ts: change both together. No
// allocation in the sample loop.
#pragma once
#include "session_fx.h"

using studio::pi;
using studio::unit;

struct Compressor
{
	double envelope {}, threshold {}, ratio {1}, makeup {1}, attack {}, release {}, knee {};
	void set (double t, double r, double a, double rel, double k, double m, double sr)
	{ threshold=t; ratio=r; attack=std::exp(-1/(a*sr)); release=std::exp(-1/(rel*sr)); knee=k; makeup=m; }
	/** The gain for this frame, from both sides' level. */
	double tick (double l, double r)
	{
		double level = std::max (std::abs(l), std::abs(r));
		double c = level > envelope ? attack : release;
		envelope = c*envelope+(1-c)*level;
		double over = 20*std::log10(std::max(envelope, 1e-12))-threshold, reduction = 0;
		if (knee > 0 && over > -knee/2 && over < knee/2) reduction = (1/ratio-1)*std::pow(over+knee/2,2)/(2*knee);
		else if (over > 0) reduction = (1/ratio-1)*over;
		return studio::dbToLin (reduction)*makeup;
	}
};

// Drive curves: 0 soft, 1 tube (asymmetric), 2 tape, 3 hard. The input is held within +-1.
inline double driveShape (int mode, double k, double x)
{
	x = std::clamp (x, -1., 1.);
	double y;
	if (mode == 1) y = x >= 0 ? std::tanh (k*x)/std::tanh (k) : std::tanh (.7*k*x)/std::tanh (.7*k);
	else if (mode == 2) y = std::atan (k*x)/std::atan (k);
	else if (mode == 3) y = std::clamp (k*x, -1., 1.);
	else y = std::tanh (k*x)/std::tanh (k);
	return y/std::sqrt (k);
}

inline int driveModeIndex (const std::string& m)
{
	return m == "tube" ? 1 : m == "tape" ? 2 : m == "hard" ? 3 : 0;
}

// Doubler voices: delay (s), LFO rate (Hz), pan.
struct DoublerVoice { double base, rate, pan; };
constexpr DoublerVoice doubler2[2] {{.012,.13,-.9},{.019,.17,.9}};
constexpr DoublerVoice doubler4[4] {{.011,.11,-1},{.017,.19,-.45},{.023,.15,.45},{.029,.23,1}};
constexpr double doublerDepth = .0025;

struct LaneDsp
{
	studio::Biquad low, presence, air, hp, lp;
	Compressor comp;
	double c[9] {}, sr {48000}, clock {};
	bool active {};
	studio::Delay lines[4];
	void init (double rate) { sr=rate; for (auto& l : lines) l.init (sr*.1); }
	/** The chain as numbers, from either way a project writes it. */
	static void numbers (const Json& j, double* out)
	{
		static const char* names[7] {"lowCut","comp","presence","air","drive","doubler","lofi"};
		if (j.kind == Json::Arr) { for (size_t i=0;i<9;i++) out[i]=i<j.a.size() ? j.a[i].num() : 0; return; }
		for (int i=0;i<7;i++) out[i]=j[names[i]].num();
		out[7]=driveModeIndex(j["driveMode"].str()); out[8]=j["doublerVoices"].num(2);
	}
	void set (const Json& j, double rate) { if (rate != sr || lines[0].buf.size()<8) init(rate); double v[9]; numbers(j,v); set(v); }
	void set (const double* v)
	{
		active=false;
		for (int i=0;i<9;i++) c[i]=v[i];
		for (int i=0;i<7;i++) if (c[i]>0) active=true;
		double cut=unit(c[0]), k=unit(c[1]), lofi=unit(c[6]);
		low.set(studio::HP,40*std::pow(7.5,cut),.7071,0,sr);
		double threshold=-10-20*k, ratio=1+5*k, anchor=-14, out=anchor <= threshold ? anchor : threshold+(anchor-threshold)/ratio;
		comp.set(threshold,ratio,.004,.18,6,studio::dbToLin(anchor-out),sr);
		presence.set(studio::PEAK,3500,.9,8*unit(c[2]),sr);
		air.set(studio::HISHELF,10000,.7071,8*unit(c[3]),sr);
		hp.set(studio::HP,20*std::pow(25.,lofi),.7071,0,sr); lp.set(studio::LP,20000/std::pow(7.,lofi),.7071,0,sr);
	}
	void process (float* L, float* R, int n)
	{
		if (!active) return;
		double sat=unit(c[4]), satK=1+6*sat, dbl=unit(c[5]), lofi=unit(c[6]);
		int mode=static_cast<int>(c[7]), voices=c[8]>=4 ? 4 : 2;
		const DoublerVoice* vs=voices==4 ? doubler4 : doubler2;
		double level=dbl*(voices==4 ? .45 : .6), lk=1+3*lofi, lnorm=std::tanh(lk)*std::sqrt(lk);
		for (int i=0;i<n;i++) {
			double l=L[i], r=R[i];
			if (c[0]>0) { l=low.l(l); r=low.r(r); }
			if (c[1]>0) { double g=comp.tick(l,r); l*=g; r*=g; }
			if (c[2]>0) { l=presence.l(l); r=presence.r(r); }
			if (c[3]>0) { l=air.l(l); r=air.r(r); }
			if (sat>0) { l=driveShape(mode,satK,l); r=driveShape(mode,satK,r); }
			if (dbl>0) {
				double m=(l+r)*.5, al=0, ar=0;
				for (int k=0;k<voices;k++) {
					double s=lines[k].read(sr*(vs[k].base+doublerDepth*std::sin(2*pi*vs[k].rate*clock))); lines[k].push(m);
					double x=(vs[k].pan+1)*.25*pi;
					al+=s*std::cos(x); ar+=s*std::sin(x);
				}
				l+=al*level; r+=ar*level; clock+=1/sr;
			}
			if (lofi>0) { l=std::tanh(lk*lp.l(hp.l(l)))/lnorm; r=std::tanh(lk*lp.r(hp.r(r)))/lnorm; }
			L[i]=static_cast<float>(l); R[i]=static_cast<float>(r);
		}
	}
	void tick (float& l, float& r) { process(&l,&r,1); }
	void clear () { low.clear(); presence.clear(); air.clear(); hp.clear(); lp.clear(); comp.envelope=0; for (auto& d:lines) d.clear(); clock=0; }
};

// A small feedback delay network for the shared reverb, with the echo and chorus.
struct SendDsp
{
	studio::Delay echo[2], chorus[2], pre[2], room[2][4];
	int size[2][4] {}; double decay[2][4] {};
	studio::Biquad tone;
	double sr {48000}, echoTime {.375}, targetEcho {.375}, preTime {.02}, phase {};
	void init (double rate) {
		sr=rate;
		for(int c=0;c<2;c++) {
			echo[c].init(sr*2); chorus[c].init(sr*.1); pre[c].init(sr*.1);
			for(int j=0;j<4;j++) { size[c][j]=static_cast<int>(std::floor(sr*(.0297+j*.0071+c*.0017))); room[c][j].init(size[c][j]); }
		}
		tone.set(studio::LP,4200,.7071,0,sr);
	}
	void set (double echoSeconds, double seconds, double preDelay) {
		targetEcho=std::min(1.9,std::max(.01,echoSeconds)); preTime=preDelay;
		for(int c=0;c<2;c++) for(int j=0;j<4;j++) decay[c][j]=std::pow(.001,size[c][j]/(sr*seconds));
	}
	void process (float (*rev)[studio::blockFrames], float (*ech)[studio::blockFrames], float (*cho)[studio::blockFrames], float* L, float* R, int n) {
		for(int i=0;i<n;i++) {
			echoTime+=(targetEcho-echoTime)/(sr*.03);
			for(int c=0;c<2;c++) {
				double y=0, e0=echo[c].read(echoTime*sr), e=c==0 ? tone.l(e0) : tone.r(e0);
				echo[c].push(ech[c][i]+e*.42); y+=e;
				double pred=pre[c].read(preTime*sr); pre[c].push(rev[c][i]);
				double sum=0;
				for(int j=0;j<4;j++) { double v=room[c][j].read(size[c][j]); room[c][j].push(pred+v*decay[c][j]); sum+=v; }
				y+=sum*.225;
				double a=chorus[c].read(sr*(.022+.004*std::sin(phase*.6))), b=chorus[c].read(sr*(.031+.004*std::sin(phase*.9)));
				chorus[c].push(cho[c][i]); y+=(a+b)*.7;
				float& out=c==0 ? L[i] : R[i]; out=static_cast<float>(out+y);
			}
			phase+=2*pi/sr; if(phase>20*pi) phase-=20*pi;
		}
	}
	void clear () { for(int c=0;c<2;c++) { echo[c].clear(); chorus[c].clear(); pre[c].clear(); for(auto& d:room[c]) d.clear(); } tone.clear(); echoTime=targetEcho; phase=0; }
};
