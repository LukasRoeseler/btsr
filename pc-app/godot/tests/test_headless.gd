extends SceneTree

## Headless verification suite for OmegaSim Hybrid PC App (Godot 4.8).
## Run: Godot_v4.8-stable_win64_console.exe --headless --path pc-app/godot --script res://tests/test_headless.gd

var _fails: Array[String] = []
var _passed: int = 0

func _check(cond: bool, name: String, detail: String = "") -> void:
	if cond:
		_passed += 1
		print("PASS: " + name)
	else:
		_fails.append(name + (": " + detail if not detail.is_empty() else ""))
		print("FAIL: " + name + (": " + detail if not detail.is_empty() else ""))

func _initialize() -> void:
	print("=== OmegaSim PC App Headless Verification (Godot %s) ===" % Engine.get_version_info()["string"])

	# 1. Real binary mesh loading (cars + Hockenheim scenery)
	var imp: Dictionary = OmegaSimMeshLoader.load_car_rig("img/autos/rally_impreza")
	_check(bool(imp.get("ok", false)) and int(imp.get("surfaces", 0)) > 0 and int(imp.get("wheel_count", 0)) == 4,
		"1a. Load rally_impreza auto.bin + 4 wheel pivots", str(imp))
	if bool(imp.get("ok", false)): (imp["root"] as Node3D).free()

	var yar: Dictionary = OmegaSimMeshLoader.load_car_rig("img/autos/rally_yaris")
	_check(bool(yar.get("ok", false)) and int(yar.get("surfaces", 0)) > 0,
		"1b. Load rally_yaris auto.bin", str(yar.get("error", "")))
	if bool(yar.get("ok", false)): (yar["root"] as Node3D).free()

	var v5: Dictionary = OmegaSimMeshLoader.load_car_rig("img/autos/v5r")
	_check(bool(v5.get("ok", false)) and int(v5.get("wheel_count", 0)) == 4,
		"1c. Load v5r auto.bin + 4 wheel pivots", "wheels=%d err=%s" % [int(v5.get("wheel_count", 0)), str(v5.get("error", ""))])
	if bool(v5.get("ok", false)): (v5["root"] as Node3D).free()

	var hock: Dictionary = OmegaSimMeshLoader.load_circuit_scenery("hockenheim")
	_check(bool(hock.get("ok", false)) and int(hock.get("surfaces", 0)) > 0,
		"1d. Load hockenheim szene.bin", str(hock.get("error", "")))
	if bool(hock.get("ok", false)): (hock["node"] as Node3D).free()

	# 2. RallyeRenderer chunk generation across biomes
	var rr: RallyeRenderer = RallyeRenderer.new()
	root.add_child(rr)
	rr._ready()
	rr.generate_showcase_stage(42026)
	_check(rr.chunks.size() >= 4, "2. RallyeRenderer generates >= 4 PBR + MultiMesh chunks", "chunks=%d" % rr.chunks.size())
	rr.free()

	# 3. BridgeServer loopback WS init + message parsing
	var bs: BridgeServer = BridgeServer.new()
	var bport: int = bs.start_server(18991)
	var parsed: Dictionary = BridgeServer.parse_message('{"t":"frame","car":{"kmh":123}}')
	_check(bport >= 18991 and str(parsed.get("t", "")) == "frame", "3. BridgeServer loopback start & JSON parse", "port=%d" % bport)
	bs.stop_server()
	bs.free()

	# 4. LocalWebServer asset lookup & path traversal protection
	var ok_idx: String = LocalWebServer.resolve_request_path("/")
	var bad_trav: String = LocalWebServer.resolve_request_path("/../../Windows/System32/drivers/etc/hosts")
	var bad_win: String = LocalWebServer.resolve_request_path("/..\\secret.txt")
	_check(not ok_idx.is_empty() and bad_trav.is_empty() and bad_win.is_empty(),
		"4. LocalWebServer resolves /index.html & blocks traversal", "ok=%s bad=%s" % [ok_idx, bad_trav])

	# 5. WebUpdater SHA-256 & app-update.json check
	var mf_abs: String = AssetPaths.resolve_file("app-update.json")
	var mf_ok: bool = false
	if not mf_abs.is_empty():
		var mf_str: String = FileAccess.get_file_as_string(mf_abs)
		var mf_var: Variant = JSON.parse_string(mf_str)
		if typeof(mf_var) == TYPE_DICTIONARY:
			var files: Array = mf_var.get("dateien", [])
			if files.size() > 0:
				var e0: Dictionary = files[0]
				var p0: String = AssetPaths.resolve_file(str(e0["p"]))
				var h0: String = WebUpdater.compute_file_sha256(p0)
				mf_ok = (h0 == str(e0["h"]).to_lower())
	_check(mf_ok, "5. WebUpdater SHA-256 matches app-update.json (CRLF->LF normalized)")

	# 6. VrController graceful handling without HMD
	var vrc: VrController = VrController.new()
	root.add_child(vrc)
	vrc._ready()
	var vr_started: bool = vrc.start_vr()
	_check(not vr_started and not vrc.last_status.is_empty() and vrc.cycle_cam_mode() == "Verfolger VR",
		"6. VrController graceful fallback without HMD + cam cycling", vrc.last_status)
	vrc.free()

	OmegaSimMeshLoader.clear_cache()
	print("=== RESULT: %d passed, %d failed ===" % [_passed, _fails.size()])
	quit(0 if _fails.is_empty() else 1)
