// Studio's mixer, the native twin of src/renderer/src/lib/studio/dsp/mixer.ts: lanes into
// buses into the master, each with a rack of effects, a fader, pan and sends, and
// automation over all of it. Change both together. Included after the host's Json type.
#pragma once
#include "session_dsp.h"

namespace studio {

struct Curve
{
	std::string to; std::vector<double> p; size_t at {};
	double value (double t)
	{
		size_t n = p.size ();
		if (t <= p[0]) return p[1];
		if (t >= p[n - 2]) return p[n - 1];
		if (at >= n - 2 || p[at] > t) at = 0;
		while (p[at + 2] <= t) at += 2;
		double span = p[at + 2] - p[at];
		return span > 0 ? p[at + 1] + (p[at + 3] - p[at + 1]) * (t - p[at]) / span : p[at + 3];
	}
};

inline std::vector<std::shared_ptr<Curve>> readCurves (const Json& list)
{
	std::vector<std::shared_ptr<Curve>> out;
	for (auto& a : list.a) {
		if (a["pts"].a.size () < 2) continue;
		auto c = std::make_shared<Curve> (); c->to = a["to"].str ();
		for (auto& v : a["pts"].a) c->p.push_back (v.num ());
		if (c->p.size () & 1) c->p.pop_back ();
		out.push_back (std::move (c));
	}
	return out;
}

constexpr int scopeSize = 2048;

struct Slot
{
	std::string id, type; bool on {true}; double mix {1}, p[24] {}, now {}, sr; int used {};
	bool fresh {true}, asleep {false};
	std::unique_ptr<Fx> fx; Delay dl, dr; float a[blockFrames] {}, b[blockFrames] {};
	std::vector<std::pair<int, std::shared_ptr<Curve>>> curves;
	Slot (std::unique_ptr<Fx> f, double rate) : sr (rate), fx (std::move (f)) { dl.init (fx->latency + 2); dr.init (fx->latency + 2); }
	void set (const Json& s, const std::vector<std::shared_ptr<Curve>>& autos, double bpm)
	{
		id = s["id"].str (); type = s["type"].str (); on = s["on"].kind == Json::Null || s["on"].b; mix = s["mix"].num (1);
		used = static_cast<int> (std::min<size_t> (24, s["p"].a.size ()));
		for (int i = 0; i < used; i++) p[i] = s["p"].a[i].num ();
		curves.clear ();
		std::string mine = "fx:" + id + ":";
		for (auto& c : autos) {
			if (c->to.compare (0, mine.size (), mine) == 0) curves.emplace_back (std::atoi (c->to.c_str () + mine.size ()), c);
			else if (c->to == "mix:" + id) curves.emplace_back (-1, c);
		}
		fx->set (p, bpm);
		if (fresh) { now = on ? mix : 0; fresh = false; }
	}
	void process (float* L, float* R, int n, double t, double bpm)
	{
		double m = mix;
		if (!curves.empty ()) {
			bool moved = false;
			for (auto& c : curves) {
				double v = c.second->value (t);
				if (c.first < 0) m = v;
				else if (c.first < 24 && p[c.first] != v) { p[c.first] = v; moved = true; }
			}
			if (moved) fx->set (p, bpm);
		}
		double to = on ? unit (m) : 0, from = now; int late = fx->latency;
		now = std::abs (to - from) < .002 ? to : from + (to - from) * (1 - std::exp (-n / (.006 * sr)));
		if (from == 0 && now == 0) {
			if (late) for (int i = 0; i < n; i++) { dl.push (L[i]); dr.push (R[i]); L[i] = f32 (dl.read (1 + late)); R[i] = f32 (dr.read (1 + late)); }
			if (!asleep) { fx->clear (); asleep = true; }
			return;
		}
		asleep = false;
		if (from == 1 && now == 1) {
			if (late) for (int i = 0; i < n; i++) { dl.push (L[i]); dr.push (R[i]); }
			fx->process (L, R, n, t);
			return;
		}
		for (int i = 0; i < n; i++) {
			if (late) { dl.push (L[i]); dr.push (R[i]); a[i] = f32 (dl.read (1 + late)); b[i] = f32 (dr.read (1 + late)); }
			else { a[i] = L[i]; b[i] = R[i]; }
		}
		fx->process (L, R, n, t);
		for (int i = 0; i < n; i++) {
			double k = from + (now - from) * (i + 1) / n;
			L[i] = f32 (a[i] + (static_cast<double> (L[i]) - a[i]) * k); R[i] = f32 (b[i] + (static_cast<double> (R[i]) - b[i]) * k);
		}
	}
	void clear () { fx->clear (); dl.clear (); dr.clear (); now = on ? unit (mix) : 0; }
};

struct Strip;
struct Edge { std::string key; Strip* bus {}; double level {1}, now {1}; bool pre {}; int wait {-1}; Delay dl, dr; std::shared_ptr<Curve> curve; };

struct Strip
{
	std::string id; double sr, gain {1}, pan {}, width {1}; bool audible {true}, solo {}, muted {};
	std::vector<std::unique_ptr<Slot>> slots; std::vector<Edge> edges;
	LaneDsp chain; double chainVals[9] {}; std::vector<std::pair<int, std::shared_ptr<Curve>>> chainCurves;
	double shared[3] {}, sharedNow[3] {}; std::shared_ptr<Curve> sharedCurves[3], gCurve, pCurve, wCurve;
	double gNow {1}, pNow {}, wNow {1}, aNow {1}; bool fresh {true};
	int depth {}, own {};
	float L[blockFrames] {}, R[blockFrames] {};
	double pl {}, pr {}; int64_t quiet {}, hushed {};
	explicit Strip (double rate) : sr (rate) { chain.init (rate); }
	void set (const Json& s, bool heard, double bpm)
	{
		id = s["id"].str (); gain = s["gain"].num (1); pan = clampd (s["pan"].num (), -1, 1); width = s["width"].num (1); audible = heard;
		auto curves = readCurves (s["auto"]);
		auto find = [&] (const std::string& to) -> std::shared_ptr<Curve> { for (auto& c : curves) if (c->to == to) return c; return nullptr; };
		gCurve = find ("gain"); pCurve = find ("pan"); wCurve = find ("width");
		LaneDsp::numbers (s["chain"], chainVals); chain.set (chainVals);
		chainCurves.clear ();
		for (auto& c : curves) if (c->to.compare (0, 6, "chain:") == 0) chainCurves.emplace_back (std::atoi (c->to.c_str () + 6), c);
		// Projects from before the mixer name their sends; the numbers are what those came to.
		static const char* names[3] {"reverb", "echo", "chorus"}; constexpr double most[3] {.9, .7, .7};
		for (int i = 0; i < 3; i++) {
			shared[i] = s["shared"].kind == Json::Arr ? (i < static_cast<int> (s["shared"].a.size ()) ? s["shared"].a[i].num () : 0) : unit (s["fx"][names[i]].num ()) * most[i];
			sharedCurves[i] = find ("shared:" + std::to_string (i));
		}
		setRack (s["rack"], curves, bpm);
		if (fresh) { settle (); fresh = false; }
	}
	void setRack (const Json& rack, const std::vector<std::shared_ptr<Curve>>& curves, double bpm)
	{
		auto old = std::move (slots); slots.clear (); own = 0;
		for (auto& s : rack.a) {
			std::unique_ptr<Slot> slot;
			for (auto& o : old) if (o && o->id == s["id"].str () && o->type == s["type"].str ()) { slot = std::move (o); break; }
			if (!slot) { auto fx = makeFx (s["type"].str (), sr); if (!fx) continue; slot = std::make_unique<Slot> (std::move (fx), sr); }
			slot->set (s, curves, bpm); own += slot->fx->latency; slots.push_back (std::move (slot));
		}
	}
	void settle () { gNow = gain; pNow = pan; wNow = width; aNow = audible ? 1 : 0; std::copy_n (shared, 3, sharedNow); }
	void clear ()
	{
		for (auto& s : slots) s->clear ();
		chain.clear ();
		for (auto& e : edges) { e.dl.clear (); e.dr.clear (); e.now = e.level; }
		settle (); quiet = 0; hushed = 0; pl = pr = 0;
	}
};

struct MixEngine
{
	double sr, bpm {120}, vol {1}, volNow {1}, ab {}, abTo {}, loopStart {}, loopEnd {};
	std::vector<std::unique_ptr<Strip>> lanes, buses;
	Strip master; SendDsp sends; Compressor limiter;
	bool first {true}, safety {true}, clickOn {false}; double clickOffset {}, clickGain {}, clickBeats {4};
	int latency {};
	float rev[2][blockFrames] {}, ech[2][blockFrames] {}, cho[2][blockFrames] {}, tl[blockFrames] {}, tr[blockFrames] {}, refL[blockFrames] {}, refR[blockFrames] {};
	Biquad k1, k2; double kSum {}; int kN {}; std::vector<double> loud;
	std::string scope; float scopeIn[scopeSize] {}, scopeOut[scopeSize] {}; int scopeAt {};

	explicit MixEngine (double rate) : sr (rate), master (rate)
	{
		master.id = "master"; master.fresh = false; sends.init (sr); limiter.set (-1.5, 20, .001, .12, 0, 1, sr);
		k1.set (HISHELF, 1500, .7071, 4, sr); k2.set (HP, 38, .5, 0, sr); loud.reserve (80);
	}
	void configure (const Json& p, const Json& laneSpecs)
	{
		bpm = p["bpm"].num (120); vol = p["masterGain"].num (1); safety = p["safety"].kind == Json::Null || p["safety"].b; scope = p["scope"].str ();
		if (first) { volNow = vol; first = false; }
		sends.set (p["echoSeconds"].num (.375), p["reverbSeconds"].num (1.7), p["preDelay"].num (.02));
		auto& c = p["click"]; clickOn = c["on"].b; clickOffset = c["offset"].num (); clickGain = c["gain"].num (.3); clickBeats = std::max (1., c["beats"].num (4));
		lanes = take (laneSpecs, lanes); buses = take (p["buses"], buses);
		inOrder (p["buses"]);
		auto curves = readCurves (p["auto"]);
		master.setRack (p["rack"], curves, bpm); master.gCurve = nullptr;
		for (auto& a : curves) if (a->to == "gain") master.gCurve = a;
		wire (p["buses"], laneSpecs);
	}
	std::vector<std::unique_ptr<Strip>> take (const Json& list, std::vector<std::unique_ptr<Strip>>& old)
	{
		bool solo = false; for (auto& s : list.a) solo |= s["solo"].b;
		std::vector<std::unique_ptr<Strip>> out;
		for (auto& s : list.a) {
			std::unique_ptr<Strip> strip;
			for (auto& o : old) if (o && o->id == s["id"].str ()) { strip = std::move (o); break; }
			if (!strip) strip = std::make_unique<Strip> (sr);
			strip->set (s, !s["muted"].b && (!solo || s["solo"].b), bpm);
			out.push_back (std::move (strip));
		}
		return out;
	}
	static const Json* specOf (const Json& list, const std::string& id) { for (auto& s : list.a) if (s["id"].str () == id) return &s; return nullptr; }
	int rank (const std::string& id) const { for (size_t i = 0; i < buses.size (); i++) if (buses[i] && buses[i]->id == id) return static_cast<int> (i); return -1; }
	void inOrder (const Json& specs)
	{
		std::vector<int> order, seen (buses.size (), 0);
		std::function<void (int)> visit = [&] (int b) {
			if (b < 0 || seen[b]) return;
			seen[b] = 1;
			if (auto* s = specOf (specs, buses[b]->id)) {
				visit (rank ((*s)["out"].str ()));
				for (auto& x : (*s)["sends"].a) visit (rank (x["to"].str ()));
			}
			order.insert (order.begin (), b);
		};
		for (size_t i = 0; i < buses.size (); i++) visit (static_cast<int> (i));
		std::vector<std::unique_ptr<Strip>> next;
		for (int b : order) next.push_back (std::move (buses[b]));
		buses = std::move (next);
	}
	void wire (const Json& busSpecs, const Json& laneSpecs)
	{
		for (int i = static_cast<int> (buses.size ()) - 1; i >= 0; i--) if (auto* s = specOf (busSpecs, buses[i]->id)) join (*buses[i], *s, i);
		for (auto& l : lanes) if (auto* s = specOf (laneSpecs, l->id)) join (*l, *s, -1);
		latency = master.own;
		for (auto& l : lanes) latency = std::max (latency, l->depth);
	}
	void join (Strip& strip, const Json& s, int mine)
	{
		auto to = [&] (const std::string& id) -> Strip* { int r = rank (id); return r > mine ? buses[r].get () : nullptr; };
		std::vector<Edge> next;
		auto add = [&] (const std::string& key, Strip* bus, double level, bool pre) {
			Edge e; bool had = false;
			for (auto& o : strip.edges) if (o.key == key) { e = std::move (o); had = true; o.key.clear (); break; }
			e.key = key; e.bus = bus; e.level = level; e.pre = pre; e.curve = nullptr;
			if (!had) e.now = level;
			for (auto& c : readCurves (s["auto"])) if (c->to == "send:" + key) { e.curve = c; break; }
			next.push_back (std::move (e));
		};
		add ("out", to (s["out"].str ()), s["outLevel"].num (1), false);
		for (auto& x : s["sends"].a) if (auto* b = to (x["to"].str ())) add (x["to"].str (), b, x["level"].num (), x["pre"].b);
		int longest = 0;
		for (auto& e : next) longest = std::max (longest, e.bus ? e.bus->depth : master.own);
		for (auto& e : next) { int wait = longest - (e.bus ? e.bus->depth : master.own); if (wait != e.wait) { e.wait = wait; e.dl.init (wait + 2); e.dr.init (wait + 2); } }
		strip.edges = std::move (next); strip.depth = strip.own + longest;
	}
	double wrap (double t) const { double span = loopEnd - loopStart; return span > 0 && t >= loopEnd ? loopStart + std::fmod (t - loopStart, span) : t; }

	void look (Slot& slot, float* L, float* R, int n, double t)
	{
		if (scope.empty () || slot.id != scope) { slot.process (L, R, n, t, bpm); return; }
		int at = scopeAt;
		for (int i = 0; i < n; i++) scopeIn[(at + i) & (scopeSize - 1)] = (L[i] + R[i]) * .5f;
		slot.process (L, R, n, t, bpm);
		for (int i = 0; i < n; i++) { scopeOut[at & (scopeSize - 1)] = (L[i] + R[i]) * .5f; at++; }
		scopeAt = at & (scopeSize - 1);
	}
	void strip (Strip& s, float* mixL, float* mixR, int n, double t)
	{
		float *L = s.L, *R = s.R;
		if (s.audible) { if (s.hushed > sr * .4) { for (auto& x : s.slots) x->clear (); s.chain.clear (); for (auto& e : s.edges) { e.dl.clear (); e.dr.clear (); } } s.hushed = 0; }
		else if ((s.hushed += n) > sr * .4) { s.pl = s.pr = 0; return; }
		double loudest = 0;
		for (int i = 0; i < n; i++) loudest = std::max (loudest, static_cast<double> (std::max (std::abs (L[i]), std::abs (R[i]))));
		if (loudest > 1e-7) s.quiet = 0;
		else if (s.quiet > sr * 4.5) return;
		double at = t + s.depth / sr;
		for (auto& slot : s.slots) { look (*slot, L, R, n, wrap (at)); at -= slot->fx->latency / sr; }
		at = wrap (at);
		bool pre = false; for (auto& e : s.edges) pre |= e.pre;
		if (pre) { std::copy_n (L, n, tl); std::copy_n (R, n, tr); }
		double g0 = s.gNow, g1 = s.gCurve ? s.gCurve->value (at) : s.gain, ease = 1 - std::exp (-n / (.005 * sr));
		s.gNow = s.gCurve ? g1 : std::abs (g1 - g0) < 1e-5 ? g1 : g0 + (g1 - g0) * ease;
		if (g0 != 1 || s.gNow != 1) for (int i = 0; i < n; i++) { double g = g0 + (s.gNow - g0) * (i + 1) / n; L[i] = f32 (L[i] * g); R[i] = f32 (R[i] * g); }
		if (!s.chainCurves.empty ()) { for (auto& c : s.chainCurves) if (c.first < 9) s.chainVals[c.first] = c.second->value (at); s.chain.set (s.chainVals); }
		s.chain.process (L, R, n);
		double w1 = s.wCurve ? s.wCurve->value (at) : s.width;
		if (s.wNow != 1 || w1 != 1) {
			double w0 = s.wNow; s.wNow = std::abs (w1 - w0) < 1e-4 ? w1 : w0 + (w1 - w0) * ease;
			for (int i = 0; i < n; i++) { double w = w0 + (s.wNow - w0) * (i + 1) / n, l = L[i], r = R[i], m = (l + r) * .5, d = (l - r) * .5 * w; L[i] = f32 (m + d); R[i] = f32 (m - d); }
		}
		double p1 = s.pCurve ? clampd (s.pCurve->value (at), -1, 1) : s.pan, p0 = s.pNow;
		s.pNow = std::abs (p1 - p0) < 1e-4 ? p1 : p0 + (p1 - p0) * ease;
		if (p0 != 0 || s.pNow != 0) for (int i = 0; i < n; i++) {
			double p = p0 + (s.pNow - p0) * (i + 1) / n;
			if (p <= 0) { double a = (p + 1) * pi / 2; L[i] = f32 (L[i] + R[i] * std::cos (a)); R[i] = f32 (R[i] * std::sin (a)); }
			else { double a = p * pi / 2; R[i] = f32 (R[i] + L[i] * std::sin (a)); L[i] = f32 (L[i] * std::cos (a)); }
		}
		double a0 = s.aNow, a1 = s.audible ? 1 : 0;
		s.aNow = std::abs (a1 - a0) < .001 ? a1 : a0 + (a1 - a0) * ease;
		double out = 0;
		for (int i = 0; i < n; i++) {
			double k = a0 == 1 && s.aNow == 1 ? 1 : a0 + (s.aNow - a0) * (i + 1) / n;
			L[i] = f32 (L[i] * k); R[i] = f32 (R[i] * k);
			if (pre) { tl[i] = f32 (tl[i] * k); tr[i] = f32 (tr[i] * k); }
			double a = std::abs (L[i]), b = std::abs (R[i]);
			s.pl = std::max (s.pl, a); s.pr = std::max (s.pr, b); out = std::max (out, std::max (a, b));
		}
		if (loudest <= 1e-7) s.quiet = out > 1e-7 ? 0 : s.quiet + n;
		for (auto& e : s.edges) {
			double l1 = e.curve ? e.curve->value (at) : e.level, l0 = e.now;
			e.now = std::abs (l1 - l0) < 1e-5 ? l1 : l0 + (l1 - l0) * ease;
			if (!e.wait && l0 == 0 && e.now == 0) continue;
			const float *srcL = e.pre ? tl : L, *srcR = e.pre ? tr : R; float *toL = e.bus ? e.bus->L : mixL, *toR = e.bus ? e.bus->R : mixR;
			for (int i = 0; i < n; i++) {
				double k = l0 + (e.now - l0) * (i + 1) / n;
				if (e.wait) { e.dl.push (srcL[i] * k); e.dr.push (srcR[i] * k); toL[i] = f32 (toL[i] + e.dl.read (1 + e.wait)); toR[i] = f32 (toR[i] + e.dr.read (1 + e.wait)); }
				else { toL[i] = f32 (toL[i] + srcL[i] * k); toR[i] = f32 (toR[i] + srcR[i] * k); }
			}
		}
		for (int k = 0; k < 3; k++) {
			double v1 = s.sharedCurves[k] ? s.sharedCurves[k]->value (at) : s.shared[k], v0 = s.sharedNow[k];
			double v = s.sharedNow[k] = std::abs (v1 - v0) < 1e-5 ? v1 : v0 + (v1 - v0) * ease;
			if (v0 == 0 && v == 0) continue;
			float (*to)[blockFrames] = k == 0 ? rev : k == 1 ? ech : cho;
			for (int i = 0; i < n; i++) { double g = v0 + (v - v0) * (i + 1) / n; to[0][i] = f32 (to[0][i] + L[i] * g); to[1][i] = f32 (to[1][i] + R[i] * g); }
		}
	}
	/** The next n (at most blockFrames) frames; each lane's L and R hold its input, read `depth` frames ahead of t. */
	void block (float* outL, float* outR, int n, double t)
	{
		std::fill_n (outL, n, 0.f); std::fill_n (outR, n, 0.f);
		for (auto& b : buses) { std::fill_n (b->L, n, 0.f); std::fill_n (b->R, n, 0.f); }
		for (int c = 0; c < 2; c++) { std::fill_n (rev[c], n, 0.f); std::fill_n (ech[c], n, 0.f); std::fill_n (cho[c], n, 0.f); }
		for (auto& s : lanes) strip (*s, outL, outR, n, t);
		for (auto& s : buses) strip (*s, outL, outR, n, t);
		sends.process (rev, ech, cho, outL, outR, n);
		double at = t + master.own / sr;
		for (auto& slot : master.slots) { look (*slot, outL, outR, n, wrap (at)); at -= slot->fx->latency / sr; }
		double v0 = volNow, v1 = master.gCurve ? master.gCurve->value (t) : vol, beat = 60 / bpm;
		volNow = std::abs (v1 - v0) < 1e-5 ? v1 : v0 + (v1 - v0) * (1 - std::exp (-n / (.005 * sr)));
		for (int i = 0; i < n; i++) {
			double l = outL[i], r = outR[i];
			if (safety) { double g = limiter.tick (l, r); l *= g; r *= g; }
			ab += (abTo - ab) / (sr * .01);
			if (ab > 1e-6) { l = l * (1 - ab) + refL[i] * ab; r = r * (1 - ab) + refR[i] * ab; }
			double v = v0 + (volNow - v0) * (i + 1) / n;
			l *= v; r *= v;
			outL[i] = f32 (l); outR[i] = f32 (r);
			master.pl = std::max (master.pl, std::abs (l)); master.pr = std::max (master.pr, std::abs (r));
			double x = k2.l (k1.l (l)), y = k2.r (k1.r (r));
			kSum += x * x + y * y;
			if (++kN >= sr * .1) { if (loud.size () < 64) loud.push_back (kSum / kN); kSum = 0; kN = 0; }
			if (clickOn) {
				double s = (wrap (t + i / sr) - clickOffset) / beat, k = std::floor (s + 1e-9), into = (s - k) * beat;
				if (into >= 0 && into < .05) {
					double hz = std::fmod (std::fmod (k, clickBeats) + clickBeats, clickBeats) == 0 ? 1568 : 1046.5;
					double tick = std::sin (2 * pi * hz * into) * std::exp (-into * 90) * std::min (1., into * 4000) * clickGain;
					outL[i] = f32 (outL[i] + tick); outR[i] = f32 (outR[i] + tick);
				}
			}
		}
	}
	void clear ()
	{
		for (auto& s : lanes) s->clear ();
		for (auto& s : buses) s->clear ();
		master.clear (); sends.clear (); limiter.envelope = 0; volNow = vol; k1.clear (); k2.clear (); kSum = 0; kN = 0; loud.clear ();
	}
	/** What the meters read since last time, as JSON; empties them. */
	std::string meters ()
	{
		std::ostringstream o; o.precision (4);
		o << "{\"peaks\":{"; bool comma = false; std::ostringstream f; f.precision (4);
		auto one = [&] (Strip& s) {
			o << (comma ? "," : "") << jsonStr (s.id) << ":[" << s.pl << "," << s.pr << "]"; s.pl = s.pr = 0;
			for (auto& x : s.slots) f << (f.tellp () > 0 ? "," : "") << jsonStr (x->id) << ":[" << x->fx->m0 << "," << x->fx->m1 << "]";
			comma = true;
		};
		for (auto& s : lanes) one (*s);
		for (auto& s : buses) one (*s);
		one (master);
		o << "},\"fx\":{" << f.str () << "},\"loud\":["; o.precision (9);
		for (size_t i = 0; i < loud.size (); i++) o << (i ? "," : "") << loud[i];
		loud.clear (); o << "]}";
		return o.str ();
	}
};

} // namespace studio
