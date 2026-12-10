//! #171/AK3: the contract of the audio core (packages/test-kit/contract/audio-core.json) against the native core over
//! the Rust bindings; packages/audio-web/wasm/contract_test.mjs runs the same cases against the WASM core. Plays on
//! the null device (WP_AUDIO_BACKEND=null, #13), so it needs no audio device; «run» plays in real time.
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde_json::Value;
use tauri_plugin_audio::core::{self, Player, Ramp, SeqEvent, SeqRamp};

const CASES: &str = include_str!("../../test-kit/contract/audio-core.json");

fn audio(file: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../audio-core/tests/audio")
        .join(file)
}

fn num(v: &Value) -> f64 {
    v.as_f64().unwrap_or_else(|| panic!("number expected: {v}"))
}

fn int(v: &Value) -> i32 {
    i32::try_from(v.as_i64().unwrap_or_else(|| panic!("integer expected: {v}"))).unwrap()
}

/// What the case can observe of the player.
fn observe(p: &Player, what: &str) -> Value {
    match what {
        "position" => p.position().into(),
        "duration" => p.duration().into(),
        "playing" => p.is_playing().into(),
        "loopPasses" => p.loop_passes().into(),
        "metroBpm" => p.metro_bpm().into(),
        "metroRunning" => p.metro_is_running().into(),
        "seqRunning" => p.seq_is_running().into(),
        "seqBpm" => p.seq_bpm().into(),
        "seqLoopPasses" => p.seq_loop_passes().into(),
        "seqPositionBeats" => p.seq_position_beats().into(),
        other => panic!("unknown observation {other}"),
    }
}

/// Failures of `expect` now; empty if it holds.
fn failures(
    case: &str,
    p: &Player,
    expect: &serde_json::Map<String, Value>,
    kept: &BTreeMap<String, Value>,
) -> Vec<String> {
    let mut errors = Vec::new();
    for (what, want) in expect {
        if what == "unchanged" {
            let name = want.as_str().unwrap();
            let (now, then) = (num(&observe(p, name)), num(&kept[name]));
            if (now - then).abs() > 0.005 {
                errors.push(format!("{case}: {name} changed from {then} to {now}"));
            }
            continue;
        }
        let got = observe(p, what);
        let ok = match want {
            Value::Array(v) => (num(&got) - num(&v[0])).abs() <= num(&v[1]),
            Value::Bool(b) => got.as_bool() == Some(*b),
            other => panic!("unknown expectation {other}"),
        };
        if !ok {
            errors.push(format!("{case}: {what} is {got}, expected {want}"));
        }
    }
    errors
}

/// The native core applies commands on its audio thread: a standing player gets up to 500 ms to show them (waiting
/// for the state, never a fixed time). A playing one is checked at once, so waiting cannot hide a wrong position.
fn check(
    case: &str,
    p: &Player,
    expect: &serde_json::Map<String, Value>,
    kept: &BTreeMap<String, Value>,
    errors: &mut Vec<String>,
) {
    let standing = expect.get("playing") == Some(&Value::Bool(false))
        || expect.get("seqRunning") == Some(&Value::Bool(false))
        || (!p.is_playing() && !p.seq_is_running());
    let deadline = Instant::now() + Duration::from_millis(500);
    loop {
        let now = failures(case, p, expect, kept);
        if now.is_empty() {
            return;
        }
        if !standing || Instant::now() > deadline {
            errors.extend(now);
            return;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
}

fn metro(p: &Player, m: &serde_json::Map<String, Value>) {
    if let Some(v) = m.get("meter") {
        p.metro_set_meter(int(v));
    }
    if let Some(Value::Array(r)) = m.get("ramp") {
        p.metro_set_ramp(Ramp {
            enabled: true,
            start: int(&r[0]),
            target: int(&r[1]),
            step: int(&r[2]),
            every_bars: int(&r[3]),
        });
    }
    if let Some(v) = m.get("bpm") {
        p.metro_set_bpm(int(v));
    }
    if m.get("start").is_some() {
        p.metro_start();
    }
    if m.get("stop").is_some() {
        p.metro_stop();
    }
}

/// #193: one sequencer step; `samples` maps the names of the case to sample ids.
fn seq(
    case: &str,
    p: &Player,
    step: &serde_json::Map<String, Value>,
    samples: &mut BTreeMap<String, i32>,
    errors: &mut Vec<String>,
) {
    let id = |v: &Value| samples.get(v.as_str().unwrap()).copied().unwrap_or(9999);
    let code = |r: Result<(), core::Code>| r.err().unwrap_or(core::OK);
    let got = if let Some(f) = step.get("seqSample") {
        let r = p
            .seq_sample_load(&audio(f.as_str().unwrap()))
            .unwrap_or_else(|c| panic!("{case}: sample {f}: {c}"));
        samples.insert(step["as"].as_str().unwrap().to_string(), r);
        return;
    } else if let Some(Value::Array(a)) = step.get("seqSchedule") {
        let events: Vec<SeqEvent> = a[1]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| {
                let f = |k: &str, d: f64| e.get(k).map_or(d, num);
                #[allow(clippy::cast_possible_truncation)]
                SeqEvent {
                    beat: num(&e["beat"]),
                    length: f("length", 0.0),
                    volume: f("volume", 1.0) as f32,
                    pan: f("pan", 0.0) as f32,
                    sample: id(&e["sample"]),
                    track: e.get("track").map_or(0, int),
                }
            })
            .collect();
        code(p.seq_schedule(num(&a[0]), &events))
    } else if let Some(b) = step.get("seqClearFrom") {
        code(p.seq_clear_from(num(b)))
    } else if let Some(b) = step.get("seqStart") {
        code(p.seq_start(num(b)))
    } else if let Some(s) = step.get("seqFree") {
        code(p.seq_sample_free(id(s)))
    } else if let Some(Value::Array(e)) = step.get("seqEnvelope") {
        code(p.seq_track_envelope(int(&e[0]), num(&e[1]), num(&e[2]), int(&e[3])))
    } else {
        if step.contains_key("seqStop") {
            p.seq_stop();
        } else if let Some(b) = step.get("seqBpm") {
            p.seq_set_bpm(num(b));
        } else if let Some(Value::Array(l)) = step.get("seqLoop") {
            p.seq_set_loop(num(&l[0]), num(&l[1]));
        } else if let Some(Value::Array(r)) = step.get("seqRamp") {
            p.seq_set_ramp(SeqRamp {
                enabled: true,
                start: num(&r[0]),
                target: num(&r[1]),
                step: num(&r[2]),
                every_passes: int(&r[3]),
            });
        } else {
            panic!("{case}: unknown step {step:?}");
        }
        return;
    };
    let want = step.get("code").map_or(core::OK, int);
    if got != want {
        errors.push(format!("{case}: {step:?} gave {got}, expected {want}"));
    }
}

fn trim(case: &str, step: &serde_json::Map<String, Value>, errors: &mut Vec<String>) {
    let args = step["trim"].as_array().unwrap();
    let mut data = std::fs::read(audio(args[0].as_str().unwrap())).unwrap();
    if let Some(n) = step.get("bytes") {
        data.truncate(usize::try_from(n.as_u64().unwrap()).unwrap());
    }
    let expect = step["expect"].as_object().unwrap();
    let r = core::trim(&data, num(&args[1]), num(&args[2]));
    let code = r.as_ref().err().copied().unwrap_or(core::OK);
    if code != int(&expect["code"]) {
        errors.push(format!(
            "{case}: trim {args:?} code {code}, expected {}",
            expect["code"]
        ));
        return;
    }
    if let Ok(t) = r {
        let tol = num(&expect["tolerance"]);
        if (t.start - num(&expect["start"])).abs() > tol || (t.end - num(&expect["end"])).abs() > tol {
            errors.push(format!(
                "{case}: trim {args:?} kept {} … {}, expected {expect:?}",
                t.start, t.end
            ));
        }
        if t.bytes.is_empty() {
            errors.push(format!("{case}: trim {args:?} has no bytes"));
        }
    }
}

fn run_case(case: &Value, errors: &mut Vec<String>) {
    let name = case["name"].as_str().unwrap();
    // A new player per case, as the WASM runner; volume 0, nothing is audible.
    let p = Player::new().expect("player");
    p.set_volume(0.0);
    p.metro_set_volume(0.0);
    let mut kept = BTreeMap::new();
    let mut samples = BTreeMap::new();
    for step in case["steps"].as_array().unwrap() {
        let step = step.as_object().unwrap();
        if let Some(f) = step.get("load") {
            p.load(&audio(f.as_str().unwrap()))
                .unwrap_or_else(|c| panic!("{name}: load {f}: {c}"));
        } else if let Some(s) = step.get("seek") {
            p.seek(num(s));
        } else if step.contains_key("play") {
            p.play();
        } else if step.contains_key("pause") {
            p.pause();
        } else if let Some(r) = step.get("rate") {
            p.set_rate(num(r));
        } else if let Some(Value::Array(l)) = step.get("loop") {
            p.set_loop(num(&l[0]), num(&l[1]));
        } else if let Some(s) = step.get("run") {
            std::thread::sleep(Duration::from_secs_f64(num(s)));
        } else if let Some(Value::Object(m)) = step.get("metro") {
            metro(&p, m);
        } else if let Some(w) = step.get("remember") {
            let w = w.as_str().unwrap();
            kept.insert(w.to_string(), observe(&p, w));
        } else if step.contains_key("trim") {
            trim(name, step, errors);
        } else if let Some(Value::Object(e)) = step.get("expect") {
            check(name, &p, e, &kept, errors);
        } else if step.keys().any(|k| k.starts_with("seq")) {
            seq(name, &p, step, &mut samples, errors);
        } else {
            panic!("{name}: unknown step {step:?}");
        }
    }
}

/// #171/AK3: all cases of the contract, in one test (one player at a time, as on the device).
#[test]
fn native_core_fulfils_the_contract() {
    // SAFETY of the environment: set before the first player, no other thread reads it yet.
    std::env::set_var("WP_AUDIO_BACKEND", "null");
    let cases: Value = serde_json::from_str(CASES).unwrap();
    let cases = cases["cases"].as_array().unwrap();
    assert!(cases.len() >= 8);
    let mut errors = Vec::new();
    for case in cases {
        run_case(case, &mut errors);
    }
    assert!(errors.is_empty(), "{} failures:\n{}", errors.len(), errors.join("\n"));
}
