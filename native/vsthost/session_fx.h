// Studio's built-in effects, the native twin of src/renderer/src/lib/studio/dsp
// (core.ts, effects.ts, pitch.ts). Same order, same arithmetic, same numbers in: change
// both together. scripts/studio-native.test.mjs renders each effect through both and
// fails when they drift apart. No allocation once an effect has been made.
#pragma once
#include <array>
#include <functional>

namespace studio {

constexpr double pi = 3.14159265358979323846;
constexpr double tau = 2 * pi;
constexpr int blockFrames = 64;
inline double unit (double x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
inline double clampd (double x, double a, double b) { return x < a ? a : x > b ? b : x; }
inline double dbToLin (double db) { return std::pow (10., db / 20); }
inline double linToDb (double x) { return 20 * std::log10 (x > 1e-9 ? x : 1e-9); }
inline double poleFor (double seconds, double sr) { return seconds > 0 ? std::exp (-1 / (seconds * sr)) : 0; }
/** Math.round: halves go up. */
inline double jsRound (double x) { return std::floor (x + .5); }

enum { LP, HP, PEAK, HISHELF, LOSHELF, BP };

struct Biquad
{
	double b0 {1}, b1 {}, b2 {}, a1 {}, a2 {};
	double z1l {}, z2l {}, z1r {}, z2r {};
	void set (int type, double hz, double q, double db, double sr)
	{
		double w = tau * clampd (hz, 1, sr * .49) / sr;
		double c = std::cos (w), s = std::sin (w), alpha = s / (2 * q), A = std::pow (10., db / 40), a0;
		if (type == LP) { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha; }
		else if (type == HP) { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha; }
		else if (type == PEAK) { b0 = 1 + alpha * A; b1 = -2 * c; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * c; a2 = 1 - alpha / A; }
		else if (type == BP) { b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * c; a2 = 1 - alpha; }
		else {
			double t = s * std::sqrt (2 * A);
			if (type == HISHELF) {
				b0 = A * ((A + 1) + (A - 1) * c + t); b1 = -2 * A * ((A - 1) + (A + 1) * c); b2 = A * ((A + 1) + (A - 1) * c - t);
				a0 = (A + 1) - (A - 1) * c + t; a1 = 2 * ((A - 1) - (A + 1) * c); a2 = (A + 1) - (A - 1) * c - t;
			} else {
				b0 = A * ((A + 1) - (A - 1) * c + t); b1 = 2 * A * ((A - 1) - (A + 1) * c); b2 = A * ((A + 1) - (A - 1) * c - t);
				a0 = (A + 1) + (A - 1) * c + t; a1 = -2 * ((A - 1) + (A + 1) * c); a2 = (A + 1) + (A - 1) * c - t;
			}
		}
		b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
	}
	double l (double x) { double y = b0 * x + z1l; z1l = b1 * x - a1 * y + z2l; z2l = b2 * x - a2 * y; return y; }
	double r (double x) { double y = b0 * x + z1r; z1r = b1 * x - a1 * y + z2r; z2r = b2 * x - a2 * y; return y; }
	void clear () { z1l = z2l = z1r = z2r = 0; }
};

struct Delay
{
	std::vector<float> buf = std::vector<float> (4);
	int at {};
	void init (double n) { buf.assign (std::max (4, static_cast<int> (std::floor (n)) + 4), 0.f); at = 0; }
	void push (double v) { buf[at] = static_cast<float> (v); if (++at == static_cast<int> (buf.size ())) at = 0; }
	double read (double delay) const
	{
		int n = static_cast<int> (buf.size ());
		double p = at - clampd (delay, 1, n - 2);
		// A hair under 0 plus n rounds to n, one past the end.
		if (p < 0) p += n;
		if (p >= n) p = 0;
		int i = static_cast<int> (p); double f = p - i;
		int j = i + 1 == n ? 0 : i + 1;
		return static_cast<double> (buf[i]) * (1 - f) + static_cast<double> (buf[j]) * f;
	}
	void clear () { std::fill (buf.begin (), buf.end (), 0.f); at = 0; }
};

struct Allpass
{
	Delay d;
	int n {1};
	void init (double size) { n = std::max (1, static_cast<int> (std::floor (size))); d.init (n + 1); }
	double tick (double x, double g) { double y = d.read (n), v = x - g * y; d.push (v); return y + g * v; }
	void clear () { d.clear (); }
};

constexpr double noteBeats[12] {0, 4, 2, 3, 1, 1.5, .5, .75, 1. / 3, .25, 1. / 6, .125};

struct Fx
{
	int latency {};
	double m0 {}, m1 {}, sr {48000};
	explicit Fx (double rate) : sr (rate) {}
	virtual ~Fx () = default;
	virtual void set (const double* p, double bpm) = 0;
	virtual void process (float* L, float* R, int n, double t) = 0;
	virtual void clear () = 0;
};

inline float f32 (double x) { return static_cast<float> (x); }

struct Eq : Fx
{
	Biquad f[9]; bool on[9] {}; double out {1};
	using Fx::Fx;
	void set (const double* p, double) override
	{
		on[0] = p[0] > 0; on[1] = p[0] > 0 && p[2] > 0;
		if (on[1]) { f[0].set (HP, p[1], .5412, 0, sr); f[1].set (HP, p[1], 1.3066, 0, sr); } else f[0].set (HP, p[1], .7071, 0, sr);
		on[2] = p[4] != 0; f[2].set (LOSHELF, p[3], .7071, p[4], sr);
		for (int b = 0; b < 3; b++) { on[3 + b] = p[6 + b * 3] != 0; f[3 + b].set (PEAK, p[5 + b * 3], p[7 + b * 3], p[6 + b * 3], sr); }
		on[6] = p[15] != 0; f[6].set (HISHELF, p[14], .7071, p[15], sr);
		on[7] = on[8] = p[16] > 0; f[7].set (LP, p[17], .5412, 0, sr); f[8].set (LP, p[17], 1.3066, 0, sr);
		out = dbToLin (p[18]);
	}
	void process (float* L, float* R, int n, double) override
	{
		for (int k = 0; k < 9; k++) if (on[k]) for (int i = 0; i < n; i++) { L[i] = f32 (f[k].l (L[i])); R[i] = f32 (f[k].r (R[i])); }
		for (int i = 0; i < n; i++) { L[i] = f32 (L[i] * out); R[i] = f32 (R[i] * out); }
	}
	void clear () override { for (auto& x : f) x.clear (); }
};

inline double squeeze (double over, double ratio, double knee)
{
	double slope = 1 / ratio - 1;
	if (knee > 0 && over > -knee / 2 && over < knee / 2) return slope * (over + knee / 2) * (over + knee / 2) / (2 * knee);
	return over > 0 ? slope * over : 0;
}

struct Comp : Fx
{
	double th {}, ratio {1}, knee {}, att {}, rel {}, make {1}, g {};
	using Fx::Fx;
	void set (const double* p, double) override
	{
		th = p[0]; ratio = std::max (1., p[1]); knee = p[2]; att = poleFor (p[3] / 1000, sr); rel = poleFor (p[4] / 1000, sr);
		make = dbToLin (p[5] + (p[6] > 0 ? -squeeze (-th, ratio, 0) * .5 : 0));
	}
	void process (float* L, float* R, int n, double) override
	{
		double low = 0;
		for (int i = 0; i < n; i++) {
			double want = squeeze (linToDb (std::max (std::abs (L[i]), std::abs (R[i]))) - th, ratio, knee);
			double c = want < g ? att : rel;
			g = c * g + (1 - c) * want;
			if (g < low) low = g;
			double k = dbToLin (g) * make;
			L[i] = f32 (L[i] * k); R[i] = f32 (R[i] * k);
		}
		m0 = low;
	}
	void clear () override { g = 0; }
};

struct Limiter : Fx
{
	int N; Delay dl, dr; std::vector<double> req, held;
	int at {}; double sum {}, env {1}, gain {1}, ceil {1}, rel {}, min {1}; int minAge {};
	explicit Limiter (double rate) : Fx (rate)
	{
		N = std::max (2, static_cast<int> (jsRound (sr * .002))); latency = N - 1;
		dl.init (N); dr.init (N); req.assign (N, 1); held.assign (N, 1); sum = N;
	}
	void set (const double* p, double) override { gain = dbToLin (p[0]); ceil = dbToLin (p[1]); rel = 1 - poleFor (p[2] / 1000, sr); }
	void process (float* L, float* R, int n, double) override
	{
		double low = 1;
		for (int i = 0; i < n; i++) {
			double l = L[i] * gain, r = R[i] * gain, peak = std::max (std::abs (l), std::abs (r)), g = peak > ceil ? ceil / peak : 1;
			dl.push (l); dr.push (r);
			req[at] = g;
			if (g <= min) { min = g; minAge = 0; }
			else if (++minAge >= N) {
				min = 2;
				for (int k = 1; k <= N; k++) { int j = (at + k) % N; if (req[j] <= min) { min = req[j]; minAge = N - k; } }
			}
			env = min < env ? min : env + (min - env) * rel;
			sum += env - held[at]; held[at] = env;
			if (++at == N) at = 0;
			double k = sum / N;
			if (k < low) low = k;
			L[i] = f32 (dl.read (N) * k); R[i] = f32 (dr.read (N) * k);
		}
		m0 = linToDb (low);
	}
	void clear () override { dl.clear (); dr.clear (); std::fill (req.begin (), req.end (), 1.); std::fill (held.begin (), held.end (), 1.); sum = N; env = 1; at = 0; min = 1; minAge = 0; }
};

struct DeEss : Fx
{
	Biquad side, side2, split, split2; double th {}, range {}, wide {}, listen {}, att, rel, g {};
	explicit DeEss (double rate) : Fx (rate) { att = poleFor (.0008, sr); rel = poleFor (.06, sr); }
	void set (const double* p, double) override
	{
		side.set (HP, p[0], .5412, 0, sr); side2.set (HP, p[0], 1.3066, 0, sr); split.set (HP, p[0], .7071, 0, sr); split2.set (HP, p[0], .7071, 0, sr);
		th = p[1]; range = p[2]; wide = p[3]; listen = p[4];
	}
	void process (float* L, float* R, int n, double) override
	{
		double low = 0;
		for (int i = 0; i < n; i++) {
			double l = L[i], r = R[i];
			double level = linToDb (std::max (std::abs (side2.l (side.l (l))), std::abs (side2.r (side.r (r)))));
			double want = std::max (-range, squeeze (level - th, 8, 6));
			double c = want < g ? att : rel;
			g = c * g + (1 - c) * want;
			if (g < low) low = g;
			double k = dbToLin (g) - 1, hl = split.l (l), hr = split.r (r);
			double cl = wide > 0 ? l * k : hl * k, cr = wide > 0 ? r * k : hr * k;
			L[i] = f32 (listen > 0 ? -cl : l + cl); R[i] = f32 (listen > 0 ? -cr : r + cr);
		}
		m0 = low;
	}
	void clear () override { side.clear (); side2.clear (); split.clear (); split2.clear (); g = 0; }
};

struct Gate : Fx
{
	double th {}, range {}, att {}, hold {}, rel {}, g {}, left {}, env {}, fall;
	explicit Gate (double rate) : Fx (rate) { fall = poleFor (.012, sr); }
	void set (const double* p, double) override { th = dbToLin (p[0]); range = -p[1]; att = poleFor (p[2] / 1000, sr); hold = p[3] / 1000 * sr; rel = poleFor (p[4] / 1000, sr); }
	void process (float* L, float* R, int n, double) override
	{
		double low = 0;
		for (int i = 0; i < n; i++) {
			double level = std::max (std::abs (L[i]), std::abs (R[i]));
			env = level > env ? level : env * fall;
			if (env > th) left = hold; else if (left > 0) left--;
			double want = env > th || left > 0 ? 0 : range, c = want > g ? att : rel;
			g = c * g + (1 - c) * want;
			if (g < low) low = g;
			double k = dbToLin (g);
			L[i] = f32 (L[i] * k); R[i] = f32 (R[i] * k);
		}
		m0 = low;
	}
	void clear () override { g = 0; left = 0; env = 0; }
};

constexpr double doubles[6][4] {{1,1,.31,-1},{-1,1.27,.23,1},{.6,1.62,.41,.55},{-.6,.71,.37,-.55},{.35,2.05,.19,-.25},{-.35,1.9,.29,.25}};

struct Doubler : Fx
{
	Delay line; int voices {2}; double cents {}, time {}, width {}, level {}, clock {};
	explicit Doubler (double rate) : Fx (rate) { line.init (sr * .2); }
	void set (const double* p, double) override
	{
		voices = 2 + 2 * static_cast<int> (jsRound (p[0])); cents = p[1]; time = p[2] / 1000; width = p[3] / 100;
		level = p[4] / 100 * (voices == 2 ? .75 : voices == 4 ? .55 : .45);
	}
	void process (float* L, float* R, int n, double) override
	{
		for (int i = 0; i < n; i++) {
			line.push ((static_cast<double> (L[i]) + R[i]) * .5);
			double al = 0, ar = 0;
			for (int k = 0; k < voices; k++) {
				auto& v = doubles[k];
				double depth = (std::pow (2., cents / 1200) - 1) / (tau * v[2]);
				double s = line.read (1 + sr * (time * v[1] + depth * (1 + v[0] * std::sin (tau * v[2] * clock + k))));
				double x = (v[3] * width + 1) * .25 * pi;
				al += s * std::cos (x); ar += s * std::sin (x);
			}
			clock += 1 / sr;
			L[i] = f32 (L[i] + al * level); R[i] = f32 (R[i] + ar * level);
		}
	}
	void clear () override { line.clear (); clock = 0; }
};

constexpr double roomMs[8] {29.7, 37.1, 41.1, 43.7, 53.3, 59.9, 67.7, 73.1};
constexpr double diffuseMs[4] {4.77, 3.59, 12.73, 9.31};

struct Reverb : Fx
{
	Delay pre[2], room[8]; Allpass dif[2][4]; Biquad lo, hi;
	double len[8] {}, g[8] {}, damp[8] {}, v[8] {}, dampK {}, preT {1}, width {1}, duck {}, env {}, clock {}, fall;
	explicit Reverb (double rate) : Fx (rate)
	{
		for (auto& d : pre) d.init (sr * .26);
		for (int c = 0; c < 2; c++) for (int i = 0; i < 4; i++) dif[c][i].init (sr * diffuseMs[i] / 1000 * (c ? 1.07 : 1));
		for (int i = 0; i < 8; i++) room[i].init (sr * (roomMs[i] * 2 / 1000) + 64);
		fall = poleFor (.18, sr);
	}
	void set (const double* p, double) override
	{
		double scale = .35 + 1.6 * unit (p[0] / 100);
		for (int i = 0; i < 8; i++) {
			len[i] = std::floor (sr * roomMs[i] / 1000 * scale) + 1;
			g[i] = std::pow (10., -3 * len[i] / (sr * std::max (.05, p[1])));
		}
		preT = 1 + sr * p[2] / 1000;
		lo.set (HP, p[3], .7071, 0, sr); hi.set (LP, p[4], .7071, 0, sr);
		dampK = unit (p[5] / 100) * .85; width = p[6] / 100; duck = unit (p[7] / 100);
	}
	void process (float* L, float* R, int n, double) override
	{
		double wob = sr * .0004;
		for (int i = 0; i < n; i++) {
			double dry = std::max (std::abs (L[i]), std::abs (R[i]));
			env = dry > env ? dry : env * fall;
			double a = pre[0].read (preT), b = pre[1].read (preT);
			pre[0].push (L[i]); pre[1].push (R[i]);
			a = hi.l (lo.l (a)); b = hi.r (lo.r (b));
			for (int k = 0; k < 4; k++) { a = dif[0][k].tick (a, .62); b = dif[1][k].tick (b, .62); }
			double sum = 0;
			for (int k = 0; k < 8; k++) {
				double y = room[k].read (len[k] + (k & 1 ? 0 : wob * (1 + std::sin (clock * (.5 + k * .11)))));
				damp[k] = y * (1 - dampK) + damp[k] * dampK;
				v[k] = damp[k]; sum += v[k];
			}
			for (int k = 0; k < 8; k++) room[k].push ((k & 1 ? b : a) * .5 + (v[k] - sum * .25) * g[k]);
			double wl = (v[0] + v[2] - v[4] + v[6]) * .6, wr = (v[1] + v[3] - v[5] + v[7]) * .6;
			double mid = (wl + wr) * .5, side = (wl - wr) * .5 * width;
			double d = duck > 0 ? 1 - duck * unit (env * 4) : 1;
			L[i] = f32 ((mid + side) * d); R[i] = f32 ((mid - side) * d);
			clock += tau / sr;
			if (clock > 200 * tau) clock -= 200 * tau;
		}
	}
	void clear () override
	{
		for (auto& d : pre) d.clear ();
		for (auto& d : room) d.clear ();
		for (auto& c : dif) for (auto& a : c) a.clear ();
		lo.clear (); hi.clear (); std::fill (damp, damp + 8, 0.); env = 0; clock = 0;
	}
};

struct Echo : Fx
{
	Delay d[2]; Biquad lo, hi; double time {}, now {}, fb {}, ping {}, width {1}, duck {}, wob {}, env {}, clock {}, fall;
	explicit Echo (double rate) : Fx (rate) { for (auto& x : d) x.init (sr * 4.2); fall = poleFor (.15, sr); }
	void set (const double* p, double bpm) override
	{
		double beats = noteBeats[static_cast<int> (jsRound (p[0]))];
		time = clampd (beats > 0 ? beats * 60 / bpm : p[1] / 1000, .001, 4);
		if (now == 0) now = time;
		fb = p[2] / 100; lo.set (HP, p[3], .7071, 0, sr); hi.set (LP, p[4], .7071, 0, sr);
		ping = p[5]; width = p[6] / 100; duck = unit (p[7] / 100); wob = p[8] / 100;
	}
	void process (float* L, float* R, int n, double) override
	{
		for (int i = 0; i < n; i++) {
			now += (time - now) / (sr * .06);
			double l = L[i], r = R[i], dry = std::max (std::abs (l), std::abs (r));
			env = dry > env ? dry : env * fall;
			double w = wob > 0 ? sr * .0012 * wob * (1 + std::sin (clock * .7)) : 0;
			double a = hi.l (lo.l (d[0].read (now * sr + w))), b = hi.r (lo.r (d[1].read (now * sr + w)));
			if (ping > 0) { d[0].push ((l + r) * .5 + b * fb); d[1].push (a * (fb > 0 ? 1 : 0)); }
			else { d[0].push (l + a * fb); d[1].push (r + b * fb); }
			double mid = (a + b) * .5, side = (a - b) * .5 * width, k = duck > 0 ? 1 - duck * unit (env * 4) : 1;
			L[i] = f32 ((mid + side) * k); R[i] = f32 ((mid - side) * k);
			clock += tau / sr;
			if (clock > 200 * tau) clock -= 200 * tau;
		}
	}
	void clear () override { for (auto& x : d) x.clear (); lo.clear (); hi.clear (); env = 0; clock = 0; now = time; }
};

struct Widener : Fx
{
	double width {1}, mono {}, haas {}; Biquad low; Delay d;
	explicit Widener (double rate) : Fx (rate) { d.init (sr * .04); }
	void set (const double* p, double) override { width = p[0] / 100; mono = p[1]; low.set (HP, std::max (20., p[1]), .7071, 0, sr); haas = sr * p[2] / 1000; }
	void process (float* L, float* R, int n, double) override
	{
		for (int i = 0; i < n; i++) {
			double r = R[i], l = L[i];
			d.push (r);
			if (haas >= 1) r = d.read (1 + haas);
			double mid = (l + r) * .5, side = (l - r) * .5 * width;
			if (mono > 20) side = low.l (side);
			L[i] = f32 (mid + side); R[i] = f32 (mid - side);
		}
	}
	void clear () override { low.clear (); d.clear (); }
};

struct Chorus : Fx
{
	Delay d[2]; double rate {}, depth {}, time {}, fb {}, width {}, phase {}, yl {}, yr {};
	explicit Chorus (double r) : Fx (r) { for (auto& x : d) x.init (sr * .12); }
	void set (const double* p, double) override { rate = p[0]; depth = p[1] / 100; time = p[2] / 1000; fb = p[3] / 100; width = p[4] / 100; }
	void process (float* L, float* R, int n, double) override
	{
		double dep = depth * std::min (time * .9, .012), off = width * pi / 2;
		for (int i = 0; i < n; i++) {
			d[0].push (L[i] + yl * fb); d[1].push (R[i] + yr * fb);
			yl = (d[0].read (1 + sr * (time + dep * std::sin (phase))) + d[0].read (1 + sr * (time * 1.4 + dep * std::sin (phase * 1.31 + 1)))) * .7;
			yr = (d[1].read (1 + sr * (time + dep * std::sin (phase + off))) + d[1].read (1 + sr * (time * 1.4 + dep * std::sin (phase * 1.31 + 1 + off)))) * .7;
			L[i] = f32 (yl); R[i] = f32 (yr);
			phase += tau * rate / sr;
			if (phase > 200 * tau) phase -= 200 * tau;
		}
	}
	void clear () override { for (auto& x : d) x.clear (); phase = 0; yl = yr = 0; }
};

struct Flanger : Fx
{
	Delay d[2]; double rate {}, depth {}, time {}, fb {}, width {}, phase {}, yl {}, yr {};
	explicit Flanger (double r) : Fx (r) { for (auto& x : d) x.init (sr * .03); }
	void set (const double* p, double) override { rate = p[0]; depth = p[1] / 100; time = p[2] / 1000; fb = p[3] / 100; width = p[4] / 100; }
	void process (float* L, float* R, int n, double) override
	{
		double off = width * pi;
		for (int i = 0; i < n; i++) {
			double l = L[i], r = R[i];
			d[0].push (l + yl * fb); d[1].push (r + yr * fb);
			yl = d[0].read (1 + sr * time * (1 + depth * std::sin (phase)));
			yr = d[1].read (1 + sr * time * (1 + depth * std::sin (phase + off)));
			L[i] = f32 ((l + yl) * .7); R[i] = f32 ((r + yr) * .7);
			phase += tau * rate / sr;
			if (phase > tau) phase -= tau;
		}
	}
	void clear () override { for (auto& x : d) x.clear (); phase = 0; yl = yr = 0; }
};

struct Phaser : Fx
{
	double zl[12] {}, zr[12] {}, rate {}, depth {}, centre {}, fb {}, width {}, phase {}, yl {}, yr {}; int stages {4};
	using Fx::Fx;
	void set (const double* p, double) override { constexpr int counts[4] {4, 6, 8, 12}; rate = p[0]; depth = p[1] / 100; centre = p[2]; fb = p[3] / 100; stages = counts[static_cast<int> (jsRound (p[4]))]; width = p[5] / 100; }
	double coef (double ph) const
	{
		double hz = clampd (centre * std::pow (2., depth * 2 * std::sin (ph)), 30, sr * .45), t = std::tan (pi * hz / sr);
		return (t - 1) / (t + 1);
	}
	void process (float* L, float* R, int n, double) override
	{
		for (int i = 0; i < n; i++) {
			double al = coef (phase), ar = coef (phase + width * pi / 2), l = L[i], r = R[i], x = l + yl * fb, y = r + yr * fb;
			for (int k = 0; k < stages; k++) {
				double a = al * x + zl[k]; zl[k] = x - al * a; x = a;
				double b = ar * y + zr[k]; zr[k] = y - ar * b; y = b;
			}
			yl = x; yr = y;
			L[i] = f32 ((l + x) * .6); R[i] = f32 ((r + y) * .6);
			phase += tau * rate / sr;
			if (phase > tau) phase -= tau;
		}
	}
	void clear () override { std::fill (zl, zl + 12, 0.); std::fill (zr, zr + 12, 0.); phase = 0; yl = yr = 0; }
};

inline double lnCosh (double x) { double a = std::abs (x); return a + std::log1p (std::exp (-2 * a)) - 0.6931471805599453; }
inline double driveArea (int mode, double k, double x)
{
	if (mode == 1) return x >= 0 ? lnCosh (k * x) / k : lnCosh (.6 * k * x) / (.6 * k) * 1.25;
	if (mode == 2) return (x * std::atan (k * x) - std::log1p (k * k * x * x) / (2 * k)) * .8;
	if (mode == 3) { double a = std::abs (x); return a * k <= 1 ? k * x * x / 2 : a - 1 / (2 * k); }
	if (mode == 4) return -std::cos (k * x) / k;
	return lnCosh (k * x) / k;
}
inline double driveCurve (int mode, double k, double x)
{
	if (mode == 1) return x >= 0 ? std::tanh (k * x) : std::tanh (.6 * k * x) * 1.25;
	if (mode == 2) return std::atan (k * x) * .8;
	if (mode == 3) return clampd (k * x, -1, 1);
	if (mode == 4) return std::sin (k * x);
	return std::tanh (k * x);
}

struct Drive : Fx
{
	int mode {}; double k {1}, out {1}, xl {}, xr {}; bool toneOn {}; Biquad tl, th, dc;
	explicit Drive (double rate) : Fx (rate) { dc.set (HP, 12, .7071, 0, sr); }
	void set (const double* p, double) override
	{
		mode = static_cast<int> (jsRound (p[0])); k = dbToLin (p[1]); toneOn = p[2] != 0;
		tl.set (LOSHELF, 300, .7071, -p[2] * .06, sr); th.set (HISHELF, 3000, .7071, p[2] * .09, sr);
		out = dbToLin (p[3]) / std::sqrt (k);
	}
	double shape (double x, double was) const
	{
		double d = x - was;
		return std::abs (d) < 1e-5 ? driveCurve (mode, k, (x + was) * .5) : (driveArea (mode, k, x) - driveArea (mode, k, was)) / d;
	}
	void process (float* L, float* R, int n, double) override
	{
		for (int i = 0; i < n; i++) {
			double l = L[i], r = R[i], a = shape (l, xl), b = shape (r, xr);
			xl = l; xr = r;
			l = dc.l (a); r = dc.r (b);
			if (toneOn) { l = th.l (tl.l (l)); r = th.r (tl.r (r)); }
			L[i] = f32 (l * out); R[i] = f32 (r * out);
		}
	}
	void clear () override { tl.clear (); th.clear (); dc.clear (); xl = xr = 0; }
};

struct Exciter : Fx
{
	Biquad hp, hp2; double amt {}, warm {};
	using Fx::Fx;
	void set (const double* p, double) override { hp.set (HP, p[0], .7071, 0, sr); hp2.set (HP, p[0], .7071, 0, sr); amt = p[1] / 100; warm = p[2] / 100; }
	void process (float* L, float* R, int n, double) override
	{
		for (int i = 0; i < n; i++) {
			double a = hp.l (L[i]) * 6, b = hp.r (R[i]) * 6;
			double x = std::tanh (a) + warm * .5 * std::tanh (a * a), y = std::tanh (b) + warm * .5 * std::tanh (b * b);
			L[i] = f32 (L[i] + hp2.l (x) * amt * .35); R[i] = f32 (R[i] + hp2.r (y) * amt * .35);
		}
	}
	void clear () override { hp.clear (); hp2.clear (); }
};

struct Crush : Fx
{
	double step {1}, inc {1}, ph {1}, hl {}, hr {};
	using Fx::Fx;
	void set (const double* p, double) override { step = std::pow (2., p[0] - 1); inc = std::min (1., p[1] / sr); }
	void process (float* L, float* R, int n, double) override
	{
		for (int i = 0; i < n; i++) {
			ph += inc;
			if (ph >= 1) { ph -= 1; hl = std::floor (L[i] * step + .5) / step; hr = std::floor (R[i] * step + .5) / step; }
			L[i] = f32 (hl); R[i] = f32 (hr);
		}
	}
	void clear () override { ph = 1; hl = hr = 0; }
};

struct Filter : Fx
{
	Biquad a, b; double pos {}, now {}, res {}, last {9};
	using Fx::Fx;
	void set (const double* p, double) override { pos = p[0] / 100; res = p[1] / 100; }
	void process (float* L, float* R, int n, double) override
	{
		now += (pos - now) * .35;
		if (std::abs (now - pos) < 1e-4) now = pos;
		double x = now;
		if (std::abs (x) < .01) { last = 9; a.clear (); b.clear (); return; }
		if (x != last) {
			int type = x < 0 ? LP : HP; double hz = x < 0 ? 20000 * std::pow (.004, -x) : 20 * std::pow (400., x);
			a.set (type, hz, .5412 + res * 1.2, 0, sr); b.set (type, hz, 1.3066 + res * 5, 0, sr);
			last = x;
		}
		for (int i = 0; i < n; i++) { L[i] = f32 (b.l (a.l (L[i]))); R[i] = f32 (b.r (a.r (R[i]))); }
	}
	void clear () override { a.clear (); b.clear (); now = pos; last = 9; }
};

struct TapeStop : Fx
{
	Delay d[2]; bool stop {}; double down {}, up {}, speed {1}, lag {}, gain {1};
	explicit TapeStop (double rate) : Fx (rate) { for (auto& x : d) x.init (sr * 10); }
	void set (const double* p, double) override { stop = p[0] > .5; down = 1 / (std::max (.02, p[1]) * sr); up = 1 / (std::max (.02, p[2]) * sr); }
	void process (float* L, float* R, int n, double) override
	{
		double most = sr * 9.9;
		for (int i = 0; i < n; i++) {
			d[0].push (L[i]); d[1].push (R[i]);
			if (stop) speed = std::max (0., speed - down);
			else if (speed < 1) {
				if (speed == 0) lag = 0;
				speed = std::min (1., speed + up);
				if (speed == 1) gain = 0;
			}
			if (speed < 1) {
				lag = std::min (most, lag + 1 - speed);
				double g = std::min (1., speed * 8);
				L[i] = f32 (d[0].read (1 + lag) * g); R[i] = f32 (d[1].read (1 + lag) * g);
			} else if (lag > 0) {
				gain = std::min (1., gain + 1 / (sr * .03));
				L[i] = f32 (L[i] * gain + d[0].read (1 + lag) * (1 - gain)); R[i] = f32 (R[i] * gain + d[1].read (1 + lag) * (1 - gain));
				if (gain == 1) lag = 0;
			}
		}
	}
	void clear () override { for (auto& x : d) x.clear (); speed = stop ? 0 : 1; lag = 0; gain = 1; }
};

inline double cycle (double t, double seconds) { double x = t / seconds; return x - std::floor (x); }

struct AutoPan : Fx
{
	double len {1}, depth {}, pan {}, edge {};
	using Fx::Fx;
	void set (const double* p, double bpm) override
	{
		double beats = noteBeats[static_cast<int> (jsRound (p[0]))];
		len = beats > 0 ? beats * 60 / bpm : 1 / std::max (.01, p[1]); depth = p[2] / 100; pan = p[3]; edge = 1 + p[4] / 100 * 14;
	}
	void process (float* L, float* R, int n, double t) override
	{
		for (int i = 0; i < n; i++) {
			double s = std::sin (tau * cycle (t + i / sr, len)), v = edge > 1 ? std::tanh (s * edge) / std::tanh (edge) : s;
			if (pan > 0) { L[i] = f32 (L[i] * (1 - depth * unit (v))); R[i] = f32 (R[i] * (1 - depth * unit (-v))); }
			else { double k = 1 - depth * (.5 - .5 * v); L[i] = f32 (L[i] * k); R[i] = f32 (R[i] * k); }
		}
	}
	void clear () override {}
};

struct Pump : Fx
{
	double len {1}, depth {}, bend {1}, off {};
	using Fx::Fx;
	void set (const double* p, double bpm) override
	{
		int k = static_cast<int> (jsRound (p[0])) + 1; double beats = k < 12 && noteBeats[k] > 0 ? noteBeats[k] : 1;
		len = beats * 60 / bpm; depth = p[1] / 100; bend = std::pow (3., p[2] / 100); off = p[3] / 100;
	}
	void process (float* L, float* R, int n, double t) override
	{
		for (int i = 0; i < n; i++) {
			double x = cycle (t + i / sr - off * len, len), v = x < .03 ? 1 - x / .03 : std::pow (unit ((x - .03) / .72), bend), k = 1 - depth * (1 - v);
			L[i] = f32 (L[i] * k); R[i] = f32 (R[i] * k);
		}
	}
	void clear () override {}
};

struct Shaper : Fx
{
	double fast {}, slow {}, longer {}, a {}, s {}, out {1}, g {1}, cf, cs, cl, ca, cg;
	explicit Shaper (double rate) : Fx (rate) { cf = poleFor (.012, sr); cs = poleFor (.02, sr); ca = poleFor (.0006, sr); cl = poleFor (.35, sr); cg = poleFor (.001, sr); }
	void set (const double* p, double) override { a = p[0] / 100; s = p[1] / 100; out = dbToLin (p[2]); }
	void process (float* L, float* R, int n, double) override
	{
		for (int i = 0; i < n; i++) {
			double x = std::max (std::abs (L[i]), std::abs (R[i]));
			fast = x > fast ? ca * fast + (1 - ca) * x : cf * fast;
			slow = cs * slow + (1 - cs) * fast;
			longer = x > longer ? ca * longer + (1 - ca) * x : cl * longer;
			double hit = clampd (linToDb (fast) - linToDb (slow), 0, 18), body = clampd (linToDb (longer) - linToDb (fast), 0, 24);
			double want = fast < 1e-6 ? 1 : dbToLin (clampd (a * hit * .9 + s * body * .6, -24, 18));
			g = cg * g + (1 - cg) * want;
			L[i] = f32 (L[i] * (g * out)); R[i] = f32 (R[i] * (g * out));
		}
	}
	void clear () override { fast = slow = longer = 0; g = 1; }
};

struct Vinyl : Fx
{
	Delay d[2]; double wow {}, flut {}, crack {}, hiss {}, age {}, phase {}, pop {}, popHeld {}; int64_t seed {22222}; Biquad hp, lp, nz;
	explicit Vinyl (double rate) : Fx (rate) { for (auto& x : d) x.init (sr * .05); nz.set (BP, 3200, .4, 0, sr); }
	void set (const double* p, double) override
	{
		wow = p[0] / 100; flut = p[1] / 100; crack = p[2] / 100; hiss = p[3] / 100; age = p[4] / 100;
		hp.set (HP, 20 * std::pow (14., age), .7071, 0, sr); lp.set (LP, 19000 / std::pow (6., age), .7071, 0, sr);
	}
	double noise () { seed = (seed * 48271) % 2147483647; return static_cast<double> (seed) / 1073741823.5 - 1; }
	void process (float* L, float* R, int n, double) override
	{
		for (int i = 0; i < n; i++) {
			d[0].push (L[i]); d[1].push (R[i]);
			double w = sr * (.004 * wow * (1 + std::sin (phase * .55)) + .0004 * flut * (1 + std::sin (phase * 8.3)));
			double l = d[0].read (1 + w), r = d[1].read (1 + w);
			if (age > 0) { l = lp.l (hp.l (l)); r = lp.r (hp.r (r)); }
			double a = noise (), b = noise ();
			if (crack > 0) {
				if (a > 1 - .0009 * crack) pop = b;
				popHeld += (pop - popHeld) * .5; pop *= .55;
				l += popHeld * .16 * crack; r += popHeld * .12 * crack;
			}
			if (hiss > 0) { l += nz.l (a) * .03 * hiss; r += nz.r (b) * .03 * hiss; }
			L[i] = f32 (l); R[i] = f32 (r);
			phase += tau / sr;
			if (phase > 200 * tau) phase -= 200 * tau;
		}
	}
	void clear () override { for (auto& x : d) x.clear (); hp.clear (); lp.clear (); nz.clear (); phase = 0; seed = 22222; pop = popHeld = 0; }
};

struct Utility : Fx
{
	double p[5] {1};
	using Fx::Fx;
	void set (const double* v, double) override { for (int i = 0; i < 5; i++) p[i] = v[i]; p[0] = dbToLin (v[0]); }
	void process (float* L, float* R, int n, double) override
	{
		for (int i = 0; i < n; i++) {
			double l = L[i] * (p[3] > 0 ? -p[0] : p[0]), r = R[i] * (p[4] > 0 ? -p[0] : p[0]);
			if (p[2] > 0) std::swap (l, r);
			if (p[1] > 0) l = r = (l + r) * .5;
			L[i] = f32 (l); R[i] = f32 (r);
		}
	}
	void clear () override {}
};

// ─── Pitch ───────────────────────────────────────────────────────────────────

constexpr int ringSize = 16384, ringMask = ringSize - 1, hopFrames = 128, keepCount = 256;
constexpr double voiceRanges[4][2] {{70, 1000}, {150, 1100}, {90, 700}, {55, 420}};

struct VoiceShifter
{
	double sr; int delay, m;
	std::vector<float> x[2], out[6], sum[3], d;
	Biquad low1, low2;
	int64_t dAt {}, pos {}, eN {}, mN {};
	double corr[260] {}, eTime[keepCount] {}, ePer[keepCount] {}, mark[keepCount] {}, mPer[keepCount] {};
	bool mVoiced[keepCount] {};
	double period {}, next[3] {}, minHz {70}, maxHz {1000}, clearness {.6}, now {};
	int wide {}, voices {1};
	double ratio[3] {1, 1, 1}, formant[3] {1, 1, 1};
	std::function<void (double)> onHop {[] (double) {}};

	explicit VoiceShifter (double rate) : sr (rate)
	{
		delay = static_cast<int> (jsRound (sr * .045)); m = std::max (1, static_cast<int> (jsRound (sr / 12000)));
		for (auto& b : x) b.assign (ringSize, 0.f);
		for (auto& b : out) b.assign (ringSize, 0.f);
		for (auto& b : sum) b.assign (ringSize, 0.f);
		d.assign (1024, 0.f);
		low1.set (LP, 1100, .5412, 0, sr); low2.set (LP, 1100, 1.3066, 0, sr);
	}
	void setVoice (double range, double tracking)
	{
		int k = static_cast<int> (clampd (jsRound (range), 0, 3));
		minHz = voiceRanges[k][0]; maxHz = voiceRanges[k][1]; clearness = .88 - .5 * unit (tracking);
	}
	void clear ()
	{
		for (auto& b : x) std::fill (b.begin (), b.end (), 0.f);
		for (auto& b : out) std::fill (b.begin (), b.end (), 0.f);
		for (auto& b : sum) std::fill (b.begin (), b.end (), 0.f);
		std::fill (d.begin (), d.end (), 0.f);
		dAt = pos = eN = mN = 0; period = 0; now = 0; wide = 0; std::fill (next, next + 3, 0.); low1.clear (); low2.clear ();
	}
	double listen ()
	{
		double dsr = sr / m;
		int lo = std::max (3, static_cast<int> (std::floor (dsr / maxHz))), hi = std::min (254, static_cast<int> (std::ceil (dsr / minHz)));
		int w = hi; int64_t s0 = dAt - w;
		double e0 = 0;
		for (int j = 0; j < w; j++) { double v = d[(s0 + j) & 1023]; e0 += v * v; }
		if (e0 / w < 1e-7) return 0;
		double best = 0;
		for (int lag = lo - 1; lag <= hi + 1; lag++) {
			double ac = 0, e1 = 0;
			for (int j = 0; j < w; j++) { double a = d[(s0 + j) & 1023], b = d[(s0 + j - lag) & 1023]; ac += a * b; e1 += b * b; }
			double v = 2 * ac / (e0 + e1 + 1e-12);
			corr[lag] = v;
			if (lag >= lo && lag <= hi && v > best) best = v;
		}
		if (best < clearness) return 0;
		int pick = 0; const double* c = corr; double was = period / m;
		for (int lag = lo; lag <= hi; lag++) {
			if (c[lag] < c[lag - 1] || c[lag] < c[lag + 1]) continue;
			bool near_ = was > 0 && std::abs (lag - was) < was * .12;
			if (c[lag] >= best * (near_ ? .82 : .93)) { pick = lag; break; }
		}
		if (!pick) return 0;
		double den = c[pick - 1] - 2 * c[pick] + c[pick + 1];
		double at = (pick + (den < 0 ? .5 * (c[pick - 1] - c[pick + 1]) / den : 0)) * m;
		int from = std::max (4, static_cast<int> (std::floor (at)) - m), to = static_cast<int> (std::ceil (at)) + m, len = std::min (2048, static_cast<int> (std::ceil (at * 1.5)));
		const auto& s = x[0];
		int64_t p0 = std::min<int64_t> (pos - len, static_cast<int64_t> (jsRound (pos - hi * m * .5 - len * .5)));
		double top = -2, before = 0, after = 0, prev = 0; int topLag = 0; bool wantAfter = false;
		for (int lag = from; lag <= to; lag++) {
			double ac = 0, a2 = 0, b2 = 0;
			for (int j = 0; j < len; j++) { double a = s[(p0 + j) & ringMask], b = s[(p0 + j - lag) & ringMask]; ac += a * b; a2 += a * a; b2 += b * b; }
			double v = 2 * ac / (a2 + b2 + 1e-12);
			if (wantAfter) { after = v; wantAfter = false; }
			if (v > top) { top = v; topLag = lag; before = prev; wantAfter = true; }
			prev = v;
		}
		if (topLag == from || topLag == to) return at;
		double dd = before - 2 * top + after;
		return topLag + (dd < 0 ? .5 * (before - after) / dd : 0);
	}
	double heard (double t) const
	{
		int64_t i = eN - 1;
		while (i > 0 && i > eN - keepCount + 1 && eTime[(i - 1) & 255] >= t) i--;
		return eN ? ePer[i & 255] : 0;
	}
	void cut (double until)
	{
		const auto& s = x[0];
		for (;;) {
			int64_t last = mN - 1;
			double at = last >= 0 ? mark[last & 255] : 0, was = last >= 0 ? mPer[last & 255] : hopFrames;
			double per = heard (at + was), step = per > 0 ? per : sr * .005, to = at + step;
			if (to > until) return;
			if (per > 0) {
				if (last >= 0 && mVoiced[last & 255]) {
					int room = static_cast<int> (std::floor (per * .1)), len = static_cast<int> (std::floor (per * .8));
					int64_t a0 = static_cast<int64_t> (jsRound (at)) - (len >> 1), b0 = static_cast<int64_t> (jsRound (to)) - (len >> 1);
					double best = -1e9; int by = 0;
					for (int k = -room; k <= room; k++) {
						double ac = 0, e = 0;
						for (int j = 0; j < len; j += 2) { double b = s[(b0 + k + j) & ringMask]; ac += s[(a0 + j) & ringMask] * b; e += b * b; }
						double v = ac / std::sqrt (e + 1e-9) - std::abs (k) * 1e-6;
						if (v > best) { best = v; by = k; }
					}
					to += by;
				} else {
					double best = -1; int by = 0, n = static_cast<int> (std::floor (per));
					for (int k = 0; k < n; k++) { double v = std::abs (s[(static_cast<int64_t> (jsRound (at)) + 1 + k) & ringMask]); if (v > best) { best = v; by = k; } }
					to = at + 1 + by;
				}
			}
			mark[mN & 255] = to; mPer[mN & 255] = step; mVoiced[mN & 255] = per > 0;
			mN++;
		}
	}
	static double hermite (const std::vector<float>& b, int64_t i, double f)
	{
		double a = b[(i - 1) & ringMask], c = b[i & ringMask], d = b[(i + 1) & ringMask], e = b[(i + 2) & ringMask];
		return ((((.5 * (e - a) + 1.5 * (c - d)) * f + (a - 2.5 * c + 2 * d - .5 * e)) * f + .5 * (d - a)) * f) + c;
	}
	void grain (int v, double from, double to, double half, double form, double level)
	{
		int64_t a = std::max<int64_t> (static_cast<int64_t> (std::ceil (to - half)), pos - 1 - delay), b = static_cast<int64_t> (std::floor (to + half));
		bool two = wide > 0; auto &l = out[v * 2], &r = out[v * 2 + 1], &s = sum[v];
		for (int64_t i = a; i <= b; i++) {
			double u = i - to, w = .5 + .5 * std::cos (pi * u / half), p = from + u * form;
			int64_t k = static_cast<int64_t> (std::floor (p)), o = i & ringMask; double f = p - k;
			double y = hermite (x[0], k, f) * level;
			l[o] = f32 (l[o] + y * w); r[o] = f32 (r[o] + (two ? hermite (x[1], k, f) * level : y) * w); s[o] = f32 (s[o] + w);
		}
	}
	void process (const float* l, const float* r, int n, float (*outL)[blockFrames], float (*outR)[blockFrames])
	{
		for (int i = 0; i < n; i++) {
			int64_t p = pos & ringMask;
			x[0][p] = l[i]; x[1][p] = r[i];
			if (l[i] != r[i]) wide = ringSize; else if (wide > 0) wide--;
			double y = low2.l (low1.l (l[i]));
			if (pos % m == 0) { d[dAt & 1023] = f32 (y); dAt++; }
			pos++;
			if (pos % hopFrames == 0) {
				double per = listen ();
				double span = std::min (254., std::ceil (sr / m / minHz)) * m, mid = pos - (span + per) * .5;
				eTime[eN & 255] = eN ? std::max (mid, eTime[(eN - 1) & 255] + 1) : mid; ePer[eN & 255] = per; eN++;
				period = per;
				cut (pos - delay * .45);
			}
			int64_t o = pos - 1 - delay;
			if (o < 0) { for (int v = 0; v < voices; v++) outL[v][i] = outR[v][i] = 0; continue; }
			if (o % hopFrames == 0) { now = heard (static_cast<double> (o)); onHop (now); }
			double reach = o + delay * .33;
			for (int v = 0; v < voices; v++) {
				while (next[v] < reach) {
					double s = next[v], per = heard (s);
					if (per > 0) {
						int64_t best = -1; double gap = 1e9;
						for (int64_t k = mN - 1; k >= 0 && k > mN - keepCount; k--) {
							double g = std::abs (mark[k & 255] - s);
							if (g < gap) { gap = g; best = k; } else if (mark[k & 255] < s) break;
						}
						bool still = ratio[v] == 1 && formant[v] == 1;
						double from = !still && best >= 0 && mVoiced[best & 255] && gap < per * 2.5 ? mark[best & 255] : s;
						grain (v, from, s, std::min (per, delay * .33), formant[v], std::sqrt (std::max (1., ratio[v])));
						next[v] = s + per / ratio[v];
					} else {
						double half = sr * .005;
						grain (v, s, s, half, 1, 1);
						next[v] = s + half;
					}
				}
				int64_t k = o & ringMask; double w = sum[v][k], g = w > .25 ? 1 / w : w > 0 ? 4 : 0;
				outL[v][i] = f32 (out[v * 2][k] * g); outR[v][i] = f32 (out[v * 2 + 1][k] * g);
				out[v * 2][k] = out[v * 2 + 1][k] = sum[v][k] = 0;
			}
		}
	}
};

inline double noteOf (double period, double sr) { return 69 + 12 * std::log2 (sr / period / 440); }
inline bool allowed (int mask, int k) { return (mask >> (((k % 12) + 12) % 12)) & 1; }

inline double snap (double note, int mask, double held)
{
	double best = jsRound (note), gap = 1e9; int c = static_cast<int> (jsRound (note));
	for (int k = c - 7; k <= c + 7; k++) {
		if (!allowed (mask, k)) continue;
		double g = std::abs (k - note) - (k == held ? .15 : 0);
		if (g < gap) { gap = g; best = k; }
	}
	return gap < 1e8 ? best : note;
}

struct Tune : Fx
{
	VoiceShifter v; double p[12] {}; float L[1][blockFrames] {}, R[1][blockFrames] {};
	double corr {}, held {-1}, since {}, slow {}; bool voiced {};
	explicit Tune (double rate) : Fx (rate), v (rate) { latency = v.delay; v.onHop = [this] (double per) { hop (per); }; }
	void set (const double* s, double) override { std::copy_n (s, 12, p); v.setVoice (p[9], p[10] / 100); }
	void hop (double per)
	{
		if (per <= 0) { voiced = false; m0 = m1 = 0; return; }
		double note = noteOf (per, sr), dt = hopFrames / sr;
		if (!voiced) { slow = note; held = -1; since = 0; }
		slow += (note - slow) * (1 - std::exp (-dt / .12));
		double to = snap (slow + (note - slow) * .6, static_cast<int> (p[0]), held);
		if (to != held) { held = to; since = 0; } else since += dt;
		double want = to - note;
		if (p[2] > 0) { double room = 1 - unit (p[2] / 100) * .85; want *= clampd (1 - (std::abs (want) - room * .5) / .3, 1 - unit (p[2] / 100), 1); }
		double ms = p[1] + p[3] * 2.5 * unit (since / .35), k = ms <= 0 ? 1 : 1 - std::exp (-dt * 1000 / ms);
		corr = voiced || ms <= 0 ? corr + (want - corr) * k : want * (ms < 60 ? 1 : 0);
		voiced = true;
		double moved = corr * p[8] / 100 + p[4] / 100 * (note - slow) + p[5] + p[6] / 100, ratio = std::pow (2., clampd (moved, -36, 36) / 12);
		v.ratio[0] = ratio; v.formant[0] = std::pow (2., p[7] / 12) * (p[11] > 0 ? ratio : 1);
		m0 = note; m1 = note + moved;
	}
	void process (float* l, float* r, int n, double) override { v.process (l, r, n, L, R); std::copy_n (L[0], n, l); std::copy_n (R[0], n, r); }
	void clear () override { v.clear (); corr = 0; held = -1; since = 0; voiced = false; m0 = m1 = 0; }
};

struct PitchFx : Fx
{
	VoiceShifter v; double any {}, ratio {1}, ph {}; int64_t at {}; std::vector<float> ring[2]; float L[1][blockFrames] {}, R[1][blockFrames] {}; double win;
	explicit PitchFx (double rate) : Fx (rate), v (rate) { latency = v.delay; win = jsRound (sr * .06); for (auto& b : ring) b.assign (ringSize, 0.f); }
	void set (const double* p, double) override { ratio = std::pow (2., (p[0] + p[1] / 100) / 12); any = p[3]; v.ratio[0] = ratio; v.formant[0] = std::pow (2., p[2] / 12); v.setVoice (0, .6); }
	void process (float* l, float* r, int n, double) override
	{
		if (any <= 0) { v.process (l, r, n, L, R); std::copy_n (L[0], n, l); std::copy_n (R[0], n, r); return; }
		double w = win, behind = latency - w / 2;
		for (int i = 0; i < n; i++) {
			ring[0][at & ringMask] = l[i]; ring[1][at & ringMask] = r[i];
			double a = 0, b = 0;
			for (int k = 0; k < 2; k++) {
				double q = ph + k * .5, x = q - std::floor (q), p = at - behind - x * w; int64_t j = static_cast<int64_t> (std::floor (p));
				double f = p - j, g = .5 - .5 * std::cos (tau * x);
				a += (ring[0][j & ringMask] * (1 - f) + ring[0][(j + 1) & ringMask] * f) * g;
				b += (ring[1][j & ringMask] * (1 - f) + ring[1][(j + 1) & ringMask] * f) * g;
			}
			l[i] = f32 (a); r[i] = f32 (b);
			at++; ph += (1 - ratio) / w; ph -= std::floor (ph);
		}
	}
	void clear () override { v.clear (); for (auto& b : ring) std::fill (b.begin (), b.end (), 0.f); ph = 0; at = 0; }
};

inline double climb (double note, double steps, int mask)
{
	if (!(mask & 4095)) return note + steps;
	double k = note, left = std::abs (steps); int dir = steps < 0 ? -1 : 1;
	for (int g = 0; left > 0 && g < 60; g++) { k += dir; if (allowed (mask, static_cast<int> (k))) left--; }
	return k;
}

struct Harmony : Fx
{
	VoiceShifter v; double p[13] {}, held {-1}, k; float L[3][blockFrames] {}, R[3][blockFrames] {}; std::vector<float> dry[2]; int64_t at {};
	explicit Harmony (double rate) : Fx (rate), v (rate)
	{
		v.voices = 3; latency = v.delay; k = poleFor (.02, sr / hopFrames); for (auto& b : dry) b.assign (4096, 0.f);
		v.onHop = [this] (double per) { hop (per); };
	}
	void set (const double* s, double) override { std::copy_n (s, 13, p); v.setVoice (0, .6); }
	void hop (double per)
	{
		if (per <= 0) { held = -1; m0 = 0; return; }
		double note = noteOf (per, sr), root = snap (note, static_cast<int> (p[0]), held); bool fresh = root != held;
		held = root;
		for (int i = 0; i < 3; i++) {
			double ratio = std::pow (2., (climb (root, p[1 + i * 3], static_cast<int> (p[0])) - note) / 12);
			v.ratio[i] = fresh ? ratio : ratio + (v.ratio[i] - ratio) * k; v.formant[i] = std::pow (2., p[10] / 12);
		}
		m0 = note;
	}
	void process (float* l, float* r, int n, double) override
	{
		v.process (l, r, n, L, R);
		double lead = p[11] / 100;
		for (int i = 0; i < n; i++) {
			dry[0][at & 4095] = l[i]; dry[1][at & 4095] = r[i];
			int64_t d = (at - latency) & 4095;
			double a = at >= latency ? dry[0][d] * lead : 0, b = at >= latency ? dry[1][d] * lead : 0;
			for (int c = 0; c < 3; c++) {
				double g = p[2 + c * 3] / 100;
				if (g <= 0) continue;
				double x = (p[3 + c * 3] / 100 + 1) * .25 * pi;
				a += L[c][i] * g * std::cos (x) * 1.2; b += R[c][i] * g * std::sin (x) * 1.2;
			}
			l[i] = f32 (a); r[i] = f32 (b);
			at++;
		}
	}
	void clear () override { v.clear (); for (auto& b : dry) std::fill (b.begin (), b.end (), 0.f); at = 0; held = -1; }
};

inline std::unique_ptr<Fx> makeFx (const std::string& t, double sr)
{
	if (t == "eq") return std::make_unique<Eq> (sr);
	if (t == "comp") return std::make_unique<Comp> (sr);
	if (t == "limiter") return std::make_unique<Limiter> (sr);
	if (t == "deess") return std::make_unique<DeEss> (sr);
	if (t == "gate") return std::make_unique<Gate> (sr);
	if (t == "tune") return std::make_unique<Tune> (sr);
	if (t == "pitch") return std::make_unique<PitchFx> (sr);
	if (t == "harmony") return std::make_unique<Harmony> (sr);
	if (t == "doubler") return std::make_unique<Doubler> (sr);
	if (t == "reverb") return std::make_unique<Reverb> (sr);
	if (t == "delay") return std::make_unique<Echo> (sr);
	if (t == "widener") return std::make_unique<Widener> (sr);
	if (t == "chorus") return std::make_unique<Chorus> (sr);
	if (t == "flanger") return std::make_unique<Flanger> (sr);
	if (t == "phaser") return std::make_unique<Phaser> (sr);
	if (t == "drive") return std::make_unique<Drive> (sr);
	if (t == "exciter") return std::make_unique<Exciter> (sr);
	if (t == "crush") return std::make_unique<Crush> (sr);
	if (t == "filter") return std::make_unique<Filter> (sr);
	if (t == "tapestop") return std::make_unique<TapeStop> (sr);
	if (t == "autopan") return std::make_unique<AutoPan> (sr);
	if (t == "pump") return std::make_unique<Pump> (sr);
	if (t == "shaper") return std::make_unique<Shaper> (sr);
	if (t == "vinyl") return std::make_unique<Vinyl> (sr);
	if (t == "utility") return std::make_unique<Utility> (sr);
	return nullptr;
}

} // namespace studio
