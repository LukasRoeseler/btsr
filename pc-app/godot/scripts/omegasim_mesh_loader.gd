class_name OmegaSimMeshLoader
extends RefCounted

## Runtime binary parser for OmegaSim auto.bin + auto.json (<8f verts, <H indices)
## and szene.bin + szene.json (real circuit scenery scaled * 100).
## Builds Godot 4.8 Vulkan PBR Node3D rigs with clearcoat, tinted glass, HDR lights,
## 4 wheel pivots centered on axle bounds, and real SpotLight3D/OmniLight3D.

static var _tex_cache: Dictionary = {}

static func load_texture_rel(rel_path: String) -> Texture2D:
	if rel_path.is_empty():
		return null
	if _tex_cache.has(rel_path):
		return _tex_cache[rel_path]
	var abs_path: String = AssetPaths.resolve_file(rel_path)
	if abs_path.is_empty():
		return null
	var bytes: PackedByteArray = FileAccess.get_file_as_bytes(abs_path)
	if bytes.is_empty():
		return null
	var img: Image = Image.new()
	var ext: String = abs_path.get_extension().to_lower()
	var err: Error = ERR_FILE_UNRECOGNIZED
	if ext == "webp":
		err = img.load_webp_from_buffer(bytes)
	elif ext == "png":
		err = img.load_png_from_buffer(bytes)
	elif ext == "jpg" or ext == "jpeg":
		err = img.load_jpg_from_buffer(bytes)
	if err != OK or img.is_empty():
		return null
	img.generate_mipmaps()
	var tex: ImageTexture = ImageTexture.create_from_image(img)
	_tex_cache[rel_path] = tex
	return tex

static func clear_cache() -> void:
	_tex_cache.clear()

static func parse_bin_arrays(bin_bytes: PackedByteArray, ecke0: int, ecken: int, index_ab: int, index0: int, indizes: int, scale: float = 1.0) -> Array:
	var verts: PackedVector3Array = PackedVector3Array()
	var norms: PackedVector3Array = PackedVector3Array()
	var uvs: PackedVector2Array = PackedVector2Array()
	verts.resize(ecken)
	norms.resize(ecken)
	uvs.resize(ecken)
	for i in range(ecken):
		var off: int = (ecke0 + i) * 32
		if off + 32 > bin_bytes.size():
			break
		verts[i] = Vector3(
			bin_bytes.decode_float(off) * scale,
			bin_bytes.decode_float(off + 4) * scale,
			bin_bytes.decode_float(off + 8) * scale
		)
		var nx: float = bin_bytes.decode_float(off + 12)
		var ny: float = bin_bytes.decode_float(off + 16)
		var nz: float = bin_bytes.decode_float(off + 20)
		var n: Vector3 = Vector3(nx, ny, nz)
		norms[i] = n.normalized() if n.length_squared() > 1e-8 else Vector3.UP
		uvs[i] = Vector2(
			bin_bytes.decode_float(off + 24),
			bin_bytes.decode_float(off + 28)
		)
	var idxs: PackedInt32Array = PackedInt32Array()
	idxs.resize(indizes)
	for i in range(indizes):
		var ioff: int = index_ab + (index0 + i) * 2
		if ioff + 2 > bin_bytes.size():
			break
		idxs[i] = bin_bytes.decode_u16(ioff)
	var arrays: Array = []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = verts
	arrays[Mesh.ARRAY_NORMAL] = norms
	arrays[Mesh.ARRAY_TEX_UV] = uvs
	arrays[Mesh.ARRAY_INDEX] = idxs
	return arrays

static func _make_car_material(role: String, name_str: String, tex: Texture2D, lack_hex: String, is_paint: bool) -> StandardMaterial3D:
	var mat: StandardMaterial3D = StandardMaterial3D.new()
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	if tex != null:
		mat.albedo_texture = tex
	var nl: String = name_str.to_lower()
	if role == "glas" or role == "scheinwerferglas":
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.albedo_color = Color(0.14, 0.19, 0.25, 0.36 if role == "glas" else 0.28)
		mat.metallic = 0.2
		mat.roughness = 0.04
		mat.clearcoat_enabled = true
		mat.clearcoat = 1.0
		mat.clearcoat_roughness = 0.03
		return mat
	if role == "scheinwerfer":
		mat.albedo_color = Color(1.0, 0.96, 0.88)
		mat.roughness = 0.15
		mat.emission_enabled = true
		mat.emission = Color(1.0, 0.95, 0.85)
		mat.emission_energy_multiplier = 3.5
		return mat
	if role == "ruecklicht" or role == "bremslicht":
		mat.albedo_color = Color(0.85, 0.10, 0.08)
		mat.roughness = 0.22
		mat.emission_enabled = true
		mat.emission = Color(1.0, 0.12, 0.06)
		mat.emission_energy_multiplier = 1.2
		return mat
	if role == "rad":
		if nl.contains("rim") or nl.contains("felge") or nl.contains("wheel"):
			mat.metallic = 0.78
			mat.roughness = 0.26
		else:
			mat.metallic = 0.0
			mat.roughness = 0.82
		return mat
	if nl.contains("carbon") or nl.contains("wing") or nl.contains("diff") or nl.contains("grille"):
		mat.metallic = 0.12
		mat.roughness = 0.42
		mat.clearcoat_enabled = true
		mat.clearcoat = 0.35
		mat.clearcoat_roughness = 0.28
		return mat
	if nl.contains("exhaust") or nl.contains("mirror") or nl.contains("chrome"):
		mat.metallic = 0.88
		mat.roughness = 0.18
		return mat
	# Automotive clearcoat paint
	if is_paint and not lack_hex.is_empty() and Color.html_is_valid(lack_hex):
		mat.albedo_color = Color.html(lack_hex)
	mat.metallic = 0.32
	mat.roughness = 0.22
	mat.clearcoat_enabled = true
	mat.clearcoat = 1.0
	mat.clearcoat_roughness = 0.06
	return mat

static func load_car_rig(auto_path_rel: String, lack_hex: String = "", livree_id: String = "") -> Dictionary:
	var base: String = auto_path_rel.replace("\\", "/").trim_prefix("/").trim_suffix("/")
	var json_abs: String = AssetPaths.resolve_file(base + "/auto.json")
	var bin_abs: String = AssetPaths.resolve_file(base + "/auto.bin")
	if json_abs.is_empty() or bin_abs.is_empty():
		return {"ok": false, "error": "Missing auto.json/auto.bin: " + base}

	var meta_var: Variant = JSON.parse_string(FileAccess.get_file_as_string(json_abs))
	if typeof(meta_var) != TYPE_DICTIONARY:
		return {"ok": false, "error": "Invalid auto.json: " + base}
	var meta: Dictionary = meta_var
	var bin_bytes: PackedByteArray = FileAccess.get_file_as_bytes(bin_abs)
	var index_ab: int = int(meta.get("indexAb", 0))
	var teile: Array = meta.get("teile", [])

	var livery_paint_map: Dictionary = {}
	var livery_wheel_map: Dictionary = {}
	if not livree_id.is_empty() and typeof(meta.get("livree")) == TYPE_DICTIONARY:
		var lv: Dictionary = meta["livree"]
		var paint_src: String = str(lv.get("paint", ""))
		for item in lv.get("list", []):
			if typeof(item) == TYPE_DICTIONARY and str(item.get("id", "")) == livree_id:
				if not paint_src.is_empty() and item.has("tex"):
					livery_paint_map[paint_src] = str(item["tex"])
				if typeof(item.get("radTex")) == TYPE_DICTIONARY:
					for k in item["radTex"].keys():
						livery_wheel_map[str(k)] = str(item["radTex"][k])

	var root: Node3D = Node3D.new()
	root.name = "Car_" + str(meta.get("kennung", "car"))
	var body_root: Node3D = Node3D.new()
	body_root.name = "BodyRoot"
	root.add_child(body_root)

	var body_mesh: ArrayMesh = ArrayMesh.new()
	var head_mats: Array[StandardMaterial3D] = []
	var brake_mats: Array[StandardMaterial3D] = []

	var wheel_buckets: Dictionary = {
		"FL": [], "FR": [], "RL": [], "RR": []
	}

	var paint_tex_name: String = ""
	if typeof(meta.get("livree")) == TYPE_DICTIONARY:
		paint_tex_name = str(meta["livree"].get("paint", ""))

	for t_var in teile:
		if typeof(t_var) != TYPE_DICTIONARY:
			continue
		var t: Dictionary = t_var
		var role: String = str(t.get("rolle", "karosserie"))
		var grp: String = str(t.get("gruppe", "auto"))
		var tname: String = str(t.get("name", ""))
		var tex_name: String = str(t.get("tex", ""))
		if livery_paint_map.has(tex_name):
			tex_name = str(livery_paint_map[tex_name])
		elif livery_wheel_map.has(tex_name):
			tex_name = str(livery_wheel_map[tex_name])
		var ecke0: int = int(t.get("ecke0", 0))
		var ecken: int = int(t.get("ecken", 0))
		var index0: int = int(t.get("index0", 0))
		var indizes: int = int(t.get("indizes", 0))
		if ecken <= 0 or indizes <= 0:
			continue

		var tex: Texture2D = load_texture_rel(base + "/" + tex_name) if not tex_name.is_empty() else null
		var is_paint: bool = (role == "karosserie") and (not paint_tex_name.is_empty() and str(t.get("tex", "")) == paint_tex_name)
		var mat: StandardMaterial3D = _make_car_material(role, tname, tex, lack_hex if livree_id.is_empty() else "", is_paint)
		var arr: Array = parse_bin_arrays(bin_bytes, ecke0, ecken, index_ab, index0, indizes, 1.0)

		if role == "rad" or grp == "rad":
			var achse: String = str(t.get("achse", ""))
			var verts: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
			var min_x: float = 1e9
			var max_x: float = -1e9
			var min_z: float = 1e9
			var max_z: float = -1e9
			for v in verts:
				min_x = minf(min_x, v.x)
				max_x = maxf(max_x, v.x)
				min_z = minf(min_z, v.z)
				max_z = maxf(max_z, v.z)
			var spans_lr: bool = (min_x < -0.05 and max_x > 0.05)
			var spans_fb: bool = achse.is_empty() and (min_z < -0.05 and max_z > 0.05)
			if spans_lr or spans_fb:
				var splits: Dictionary = _split_mesh_by_quadrant(arr, achse)
				for qkey in ["FL", "FR", "RL", "RR"]:
					var s_arr: Array = splits[qkey]
					if (s_arr[Mesh.ARRAY_VERTEX] as PackedVector3Array).size() > 0:
						wheel_buckets[qkey].append({"arrays": s_arr, "mat": mat})
			else:
				var cx: float = (min_x + max_x) * 0.5
				var cz: float = (min_z + max_z) * 0.5
				var is_front: bool = (achse == "vorn") or (achse != "hinten" and cz >= 0.0)
				var key: String = ("F" if is_front else "R") + ("L" if cx >= 0.0 else "R")
				wheel_buckets[key].append({"arrays": arr, "mat": mat})
		else:
			var sidx: int = body_mesh.get_surface_count()
			body_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
			body_mesh.surface_set_material(sidx, mat)
			if role == "scheinwerfer":
				head_mats.append(mat)
			elif role == "ruecklicht" or role == "bremslicht":
				brake_mats.append(mat)

	var body_inst: MeshInstance3D = MeshInstance3D.new()
	body_inst.name = "BodyMesh"
	body_inst.mesh = body_mesh
	body_root.add_child(body_inst)

	# Build 4 centered wheel pivots
	var wheel_pivots: Dictionary = {}
	var wheel_spinners: Dictionary = {}
	for wkey in ["FL", "FR", "RL", "RR"]:
		var parts_list: Array = wheel_buckets[wkey]
		if parts_list.is_empty():
			continue
		var min_v: Vector3 = Vector3(1e9, 1e9, 1e9)
		var max_v: Vector3 = Vector3(-1e9, -1e9, -1e9)
		for item in parts_list:
			var vts: PackedVector3Array = item["arrays"][Mesh.ARRAY_VERTEX]
			for v in vts:
				min_v = min_v.min(v)
				max_v = max_v.max(v)
		var center: Vector3 = (min_v + max_v) * 0.5
		var pivot: Node3D = Node3D.new()
		pivot.name = "WheelPivot_" + wkey
		pivot.position = center
		root.add_child(pivot)
		var spin_node: Node3D = Node3D.new()
		spin_node.name = "WheelSpin_" + wkey
		pivot.add_child(spin_node)
		var wmesh: ArrayMesh = ArrayMesh.new()
		for item in parts_list:
			var src_arr: Array = item["arrays"]
			var shifted: PackedVector3Array = PackedVector3Array()
			var orig_v: PackedVector3Array = src_arr[Mesh.ARRAY_VERTEX]
			shifted.resize(orig_v.size())
			for i in range(orig_v.size()):
				shifted[i] = orig_v[i] - center
			var out_arr: Array = src_arr.duplicate()
			out_arr[Mesh.ARRAY_VERTEX] = shifted
			var s_i: int = wmesh.get_surface_count()
			wmesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, out_arr)
			wmesh.surface_set_material(s_i, item["mat"])
		var winst: MeshInstance3D = MeshInstance3D.new()
		winst.mesh = wmesh
		spin_node.add_child(winst)
		wheel_pivots[wkey] = pivot
		wheel_spinners[wkey] = spin_node

	# Headlights & brake glow lights from auto.json coordinates
	var head_lights: Array[SpotLight3D] = []
	var brake_lights: Array[OmniLight3D] = []
	var lichter: Variant = meta.get("lichter")
	if typeof(lichter) == TYPE_DICTIONARY:
		for fp in lichter.get("front", []):
			if typeof(fp) == TYPE_ARRAY and fp.size() >= 3:
				var sl: SpotLight3D = SpotLight3D.new()
				sl.position = Vector3(float(fp[0]), float(fp[1]), float(fp[2]) + 0.05)
				# Point along +Z (front of car): SpotLight3D points -Z by default, so rotate 180 deg around Y
				sl.rotation_degrees = Vector3(-4.0, 180.0, 0.0)
				sl.light_color = Color(1.0, 0.96, 0.88)
				sl.light_energy = 8.0
				sl.spot_range = 75.0
				sl.spot_angle = 36.0
				sl.spot_attenuation = 1.15
				sl.shadow_enabled = false
				body_root.add_child(sl)
				head_lights.append(sl)
		for bp in lichter.get("brems", []):
			if typeof(bp) == TYPE_ARRAY and bp.size() >= 3:
				var ol: OmniLight3D = OmniLight3D.new()
				ol.position = Vector3(float(bp[0]), float(bp[1]), float(bp[2]) - 0.14)
				ol.light_color = Color(1.0, 0.10, 0.06)
				ol.light_energy = 0.25
				ol.omni_range = 2.8
				body_root.add_child(ol)
				brake_lights.append(ol)

	return {
		"ok": true,
		"root": root,
		"body_root": body_root,
		"wheel_pivots": wheel_pivots,
		"wheel_spinners": wheel_spinners,
		"head_mats": head_mats,
		"brake_mats": brake_mats,
		"head_lights": head_lights,
		"brake_lights": brake_lights,
		"meta": meta,
		"surfaces": body_mesh.get_surface_count(),
		"wheel_count": wheel_pivots.size(),
	}

static func _split_mesh_by_quadrant(arr: Array, achse: String) -> Dictionary:
	var verts: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
	var norms: PackedVector3Array = arr[Mesh.ARRAY_NORMAL]
	var uvs: PackedVector2Array = arr[Mesh.ARRAY_TEX_UV]
	var idxs: PackedInt32Array = arr[Mesh.ARRAY_INDEX]
	var out: Dictionary = {}
	var buckets: Dictionary = {}
	for qkey in ["FL", "FR", "RL", "RR"]:
		buckets[qkey] = {
			"v": PackedVector3Array(),
			"n": PackedVector3Array(),
			"u": PackedVector2Array(),
			"i": PackedInt32Array(),
			"remap": {},
		}
	var k: int = 0
	while k + 2 < idxs.size():
		var a: int = idxs[k]
		var b: int = idxs[k + 1]
		var c: int = idxs[k + 2]
		var cx: float = (verts[a].x + verts[b].x + verts[c].x) / 3.0
		var cz: float = (verts[a].z + verts[b].z + verts[c].z) / 3.0
		var is_front: bool = (achse == "vorn") or (achse != "hinten" and cz >= 0.0)
		var qkey: String = ("F" if is_front else "R") + ("L" if cx >= 0.0 else "R")
		var bk: Dictionary = buckets[qkey]
		var remap: Dictionary = bk["remap"]
		var sv: PackedVector3Array = bk["v"]
		var sn: PackedVector3Array = bk["n"]
		var su: PackedVector2Array = bk["u"]
		var si: PackedInt32Array = bk["i"]
		for oi in [a, b, c]:
			if not remap.has(oi):
				remap[oi] = sv.size()
				sv.append(verts[oi])
				sn.append(norms[oi])
				su.append(uvs[oi])
			si.append(int(remap[oi]))
		k += 3
	for qkey in ["FL", "FR", "RL", "RR"]:
		var bk: Dictionary = buckets[qkey]
		var res: Array = []
		res.resize(Mesh.ARRAY_MAX)
		res[Mesh.ARRAY_VERTEX] = bk["v"]
		res[Mesh.ARRAY_NORMAL] = bk["n"]
		res[Mesh.ARRAY_TEX_UV] = bk["u"]
		res[Mesh.ARRAY_INDEX] = bk["i"]
		out[qkey] = res
	return out

static func load_circuit_scenery(track_id: String) -> Dictionary:
	var base: String = "img/strecken/" + track_id
	var json_abs: String = AssetPaths.resolve_file(base + "/szene.json")
	var bin_abs: String = AssetPaths.resolve_file(base + "/szene.bin")
	if json_abs.is_empty() or bin_abs.is_empty():
		return {"ok": false, "error": "Missing szene.json/szene.bin: " + base}
	var meta_var: Variant = JSON.parse_string(FileAccess.get_file_as_string(json_abs))
	if typeof(meta_var) != TYPE_DICTIONARY:
		return {"ok": false, "error": "Invalid szene.json: " + base}
	var meta: Dictionary = meta_var
	var bin_bytes: PackedByteArray = FileAccess.get_file_as_bytes(bin_abs)
	var index_ab: int = int(meta.get("indexAb", 0))
	var tex_defs: Array = meta.get("texturen", [])
	var teile: Array = meta.get("teile", [])

	var mesh: ArrayMesh = ArrayMesh.new()
	for t_var in teile:
		if typeof(t_var) != TYPE_DICTIONARY:
			continue
		var t: Dictionary = t_var
		var ecke0: int = int(t.get("ecke0", 0))
		var ecken: int = int(t.get("ecken", 0))
		var index0: int = int(t.get("index0", 0))
		var indizes: int = int(t.get("indizes", 0))
		if ecken <= 0 or indizes <= 0:
			continue
		var arr: Array = parse_bin_arrays(bin_bytes, ecke0, ecken, index_ab, index0, indizes, 100.0)
		var mat: StandardMaterial3D = StandardMaterial3D.new()
		mat.cull_mode = BaseMaterial3D.CULL_DISABLED
		mat.roughness = 0.84
		var t_idx: int = int(t.get("tex", -1))
		if t_idx >= 0 and t_idx < tex_defs.size() and typeof(tex_defs[t_idx]) == TYPE_DICTIONARY:
			var td: Dictionary = tex_defs[t_idx]
			var datei: String = str(td.get("datei", ""))
			var rel: String = datei if datei.begins_with("img/") else (base + "/" + datei)
			var tx: Texture2D = load_texture_rel(rel)
			if tx != null:
				mat.albedo_texture = tx
			# Auto-attach normal maps for shared OmegaSim textures if available
			var nrm_rel: String = rel.get_basename() + "_n.webp"
			if not AssetPaths.resolve_file(nrm_rel).is_empty():
				var ntx: Texture2D = load_texture_rel(nrm_rel)
				if ntx != null:
					mat.normal_enabled = true
					mat.normal_texture = ntx
		var si: int = mesh.get_surface_count()
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
		mesh.surface_set_material(si, mat)

	var inst: MeshInstance3D = MeshInstance3D.new()
	inst.name = "Scenery_" + track_id
	inst.mesh = mesh
	return {"ok": true, "node": inst, "surfaces": mesh.get_surface_count()}
