class_name RallyeRenderer
extends Node3D

## High-detail Vulkan Forward+ Infinite Rallye renderer.
## Uses the exact same 6 biome definitions & cross-section profile (vfRallyeProfilZ)
## as src/60d4-rallye.js, upgraded with PBR normal-mapped terrain, dense 3D MultiMesh
## pine & broadleaf trees (wind shader), mossy rocks, guardrails, snow poles, chevrons,
## 4-wheel GPU gravel/mud/snow rooster-tails, and camera rain/snow streaks.

const CHUNK_N := 32
const MASSSTAB := 1.845
const DS := 5.0
const DS_M := DS / MASSSTAB

const SURFACES := [
	{"id": "asphalt", "road": [0.17, 0.18, 0.20], "rut": [0.12, 0.13, 0.15], "edge": [0.85, 0.85, 0.82], "verge": [0.22, 0.33, 0.16], "hill": [0.20, 0.30, 0.16], "glanz": 0.24, "grain": 0.18, "snow": 0.0, "rail": 1.0, "poles": 0.0, "trees": 0.85, "rocks": 0.50, "hs": 1.0, "dust": [0.74, 0.75, 0.78], "dust_rate": 0.25},
	{"id": "schotter", "road": [0.56, 0.49, 0.38], "rut": [0.43, 0.37, 0.28], "edge": [0.49, 0.43, 0.33], "verge": [0.32, 0.37, 0.20], "hill": [0.26, 0.34, 0.18], "glanz": 0.06, "grain": 0.46, "snow": 0.0, "rail": 0.20, "poles": 0.0, "trees": 1.0, "rocks": 0.85, "hs": 0.95, "dust": [0.78, 0.69, 0.54], "dust_rate": 2.4},
	{"id": "erde", "road": [0.44, 0.30, 0.19], "rut": [0.34, 0.22, 0.13], "edge": [0.39, 0.27, 0.17], "verge": [0.26, 0.34, 0.15], "hill": [0.22, 0.29, 0.14], "glanz": 0.05, "grain": 0.42, "snow": 0.0, "rail": 0.10, "poles": 0.0, "trees": 1.0, "rocks": 0.70, "hs": 0.85, "dust": [0.66, 0.47, 0.30], "dust_rate": 2.5},
	{"id": "schnee", "road": [0.85, 0.89, 0.94], "rut": [0.68, 0.74, 0.82], "edge": [0.92, 0.95, 0.99], "verge": [0.88, 0.92, 0.97], "hill": [0.80, 0.86, 0.93], "glanz": 0.18, "grain": 0.26, "snow": 1.0, "rail": 0.15, "poles": 1.0, "trees": 0.90, "rocks": 0.60, "hs": 1.25, "dust": [0.94, 0.97, 1.0], "dust_rate": 2.4},
	{"id": "eis", "road": [0.68, 0.79, 0.88], "rut": [0.56, 0.69, 0.80], "edge": [0.84, 0.91, 0.97], "verge": [0.85, 0.90, 0.96], "hill": [0.74, 0.82, 0.90], "glanz": 0.58, "grain": 0.14, "snow": 0.90, "rail": 0.20, "poles": 1.0, "trees": 0.72, "rocks": 0.82, "hs": 1.35, "dust": [0.86, 0.93, 0.99], "dust_rate": 1.2},
	{"id": "matsch", "road": [0.24, 0.18, 0.12], "rut": [0.16, 0.11, 0.07], "edge": [0.27, 0.22, 0.14], "verge": [0.20, 0.25, 0.12], "hill": [0.18, 0.23, 0.12], "glanz": 0.42, "grain": 0.36, "snow": 0.0, "rail": 0.05, "poles": 0.0, "trees": 0.95, "rocks": 0.75, "hs": 0.80, "dust": [0.30, 0.22, 0.14], "dust_rate": 2.0},
]

var pts: Array[Dictionary] = []
var chunks: Dictionary = {} # cid -> Node3D
var terrain_mat: ShaderMaterial
var foliage_mat: ShaderMaterial
var trunk_mat: StandardMaterial3D
var rock_mat: StandardMaterial3D
var rail_mat: StandardMaterial3D
var pole_mat: StandardMaterial3D
var snow_pole_mat: StandardMaterial3D
var chevron_mat: StandardMaterial3D

var _pine_mesh: ArrayMesh
var _broad_mesh: ArrayMesh
var _trunk_mesh: ArrayMesh
var _rock_mesh: ArrayMesh
var _pole_mesh: ArrayMesh
var _chevron_mesh: ArrayMesh

var _wheel_fx: Array[GPUParticles3D] = []
var _rain_fx: GPUParticles3D
var _snow_fx: GPUParticles3D
var _poller_nodes: Array[MeshInstance3D] = []
var _seed: int = 1234567

func _ready() -> void:
	_init_materials()
	_init_shared_meshes()
	_init_particles()

func _init_materials() -> void:
	terrain_mat = ShaderMaterial.new()
	terrain_mat.shader = load("res://shaders/rallye_terrain.gdshader")
	var tx_asph: Texture2D = OmegaSimMeshLoader.load_texture_rel("img/tex/asphalt.webp")
	var tx_asph_n: Texture2D = OmegaSimMeshLoader.load_texture_rel("img/tex/asphalt_n.webp")
	var tx_kies: Texture2D = OmegaSimMeshLoader.load_texture_rel("img/tex/kies.webp")
	var tx_kies_n: Texture2D = OmegaSimMeshLoader.load_texture_rel("img/tex/kies_n.webp")
	var tx_rasen: Texture2D = OmegaSimMeshLoader.load_texture_rel("img/tex/rasen.webp")
	var tx_beton: Texture2D = OmegaSimMeshLoader.load_texture_rel("img/tex/beton.webp")
	var tx_beton_n: Texture2D = OmegaSimMeshLoader.load_texture_rel("img/tex/beton_n.webp")
	if tx_asph != null: terrain_mat.set_shader_parameter("tex_asphalt", tx_asph)
	if tx_asph_n != null: terrain_mat.set_shader_parameter("tex_asphalt_n", tx_asph_n)
	if tx_kies != null: terrain_mat.set_shader_parameter("tex_kies", tx_kies)
	if tx_kies_n != null: terrain_mat.set_shader_parameter("tex_kies_n", tx_kies_n)
	if tx_rasen != null: terrain_mat.set_shader_parameter("tex_rasen", tx_rasen)
	if tx_beton != null: terrain_mat.set_shader_parameter("tex_beton", tx_beton)
	if tx_beton_n != null: terrain_mat.set_shader_parameter("tex_beton_n", tx_beton_n)

	foliage_mat = ShaderMaterial.new()
	foliage_mat.shader = load("res://shaders/foliage_wind.gdshader")

	trunk_mat = StandardMaterial3D.new()
	trunk_mat.albedo_color = Color(0.24, 0.16, 0.10)
	trunk_mat.roughness = 0.94

	rock_mat = StandardMaterial3D.new()
	rock_mat.albedo_color = Color(0.45, 0.44, 0.41)
	rock_mat.roughness = 0.90
	if tx_beton != null: rock_mat.albedo_texture = tx_beton
	if tx_beton_n != null:
		rock_mat.normal_enabled = true
		rock_mat.normal_texture = tx_beton_n

	rail_mat = StandardMaterial3D.new()
	rail_mat.albedo_color = Color(0.74, 0.77, 0.80)
	rail_mat.metallic = 0.72
	rail_mat.roughness = 0.34

	pole_mat = StandardMaterial3D.new()
	pole_mat.albedo_color = Color(0.92, 0.92, 0.90)
	pole_mat.roughness = 0.55

	snow_pole_mat = StandardMaterial3D.new()
	snow_pole_mat.albedo_color = Color(0.95, 0.44, 0.08)
	snow_pole_mat.roughness = 0.48

	chevron_mat = StandardMaterial3D.new()
	chevron_mat.albedo_color = Color(0.88, 0.16, 0.12)
	chevron_mat.roughness = 0.42

func _init_shared_meshes() -> void:
	# Multi-tier 3D spruce/pine foliage crown
	var st: SurfaceTool = SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for tier in range(3):
		var y0: float = 1.6 + tier * 2.1
		var y1: float = y0 + 3.4 - tier * 0.35
		var rad: float = 2.4 - tier * 0.58
		var shade: float = 0.72 + tier * 0.16
		var segs: int = 7
		for k in range(segs):
			var a0: float = float(k) / segs * TAU
			var a1: float = float(k + 1) / segs * TAU
			var p0: Vector3 = Vector3(cos(a0) * rad, y0, sin(a0) * rad)
			var p1: Vector3 = Vector3(cos(a1) * rad, y0, sin(a1) * rad)
			var tip: Vector3 = Vector3(0.0, y1, 0.0)
			st.set_color(Color(0.14 * shade, 0.32 * shade, 0.13 * shade))
			st.add_vertex(p0)
			st.add_vertex(tip)
			st.add_vertex(p1)
	st.generate_normals()
	_pine_mesh = st.commit()

	# Broadleaf rounded crown cluster
	var sb: SurfaceTool = SurfaceTool.new()
	sb.begin(Mesh.PRIMITIVE_TRIANGLES)
	var sph: SphereMesh = SphereMesh.new()
	sph.radius = 2.2
	sph.height = 3.8
	sph.radial_segments = 8
	sph.rings = 5
	sb.append_from(sph, 0, Transform3D(Basis(), Vector3(0.0, 4.4, 0.0)))
	sb.append_from(sph, 0, Transform3D(Basis().scaled(Vector3(0.7, 0.7, 0.7)), Vector3(1.1, 3.8, 0.7)))
	sb.append_from(sph, 0, Transform3D(Basis().scaled(Vector3(0.68, 0.68, 0.68)), Vector3(-1.0, 3.6, -0.6)))
	sb.generate_normals()
	var b_arr: Array = sb.commit_to_arrays()
	var b_cols: PackedColorArray = PackedColorArray()
	var b_verts: PackedVector3Array = b_arr[Mesh.ARRAY_VERTEX]
	b_cols.resize(b_verts.size())
	for i in range(b_verts.size()):
		var t: float = clampf((b_verts[i].y - 2.0) / 4.2, 0.0, 1.0)
		b_cols[i] = Color(0.24 + 0.14 * t, 0.42 + 0.18 * t, 0.16 + 0.08 * t)
	b_arr[Mesh.ARRAY_COLOR] = b_cols
	_broad_mesh = ArrayMesh.new()
	_broad_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, b_arr)

	# Trunk cylinder
	var ct: CylinderMesh = CylinderMesh.new()
	ct.top_radius = 0.18
	ct.bottom_radius = 0.34
	ct.height = 4.2
	ct.radial_segments = 6
	var st_tr: SurfaceTool = SurfaceTool.new()
	st_tr.begin(Mesh.PRIMITIVE_TRIANGLES)
	st_tr.append_from(ct, 0, Transform3D(Basis(), Vector3(0.0, 2.1, 0.0)))
	_trunk_mesh = st_tr.commit()

	# Mossy boulder mesh
	var sr: SphereMesh = SphereMesh.new()
	sr.radius = 1.0
	sr.height = 1.5
	sr.radial_segments = 6
	sr.rings = 4
	var st_rk: SurfaceTool = SurfaceTool.new()
	st_rk.begin(Mesh.PRIMITIVE_TRIANGLES)
	st_rk.append_from(sr, 0, Transform3D())
	var rk_arr: Array = st_rk.commit_to_arrays()
	var rk_v: PackedVector3Array = rk_arr[Mesh.ARRAY_VERTEX]
	for i in range(rk_v.size()):
		var v: Vector3 = rk_v[i]
		var jitter: float = 0.78 + 0.42 * _hash2(int(v.x * 13 + 7), int(v.z * 17 + 11))
		rk_v[i] = Vector3(v.x * jitter, v.y * (0.75 + 0.25 * jitter), v.z * jitter)
	rk_arr[Mesh.ARRAY_VERTEX] = rk_v
	var st_rk2: SurfaceTool = SurfaceTool.new()
	st_rk2.create_from_arrays(rk_arr)
	st_rk2.generate_normals()
	_rock_mesh = st_rk2.commit()

	# Bollard & chevron meshes
	var bm: BoxMesh = BoxMesh.new()
	bm.size = Vector3(0.18, 1.15, 0.14)
	var st_p: SurfaceTool = SurfaceTool.new()
	st_p.begin(Mesh.PRIMITIVE_TRIANGLES)
	st_p.append_from(bm, 0, Transform3D(Basis(), Vector3(0.0, 0.575, 0.0)))
	_pole_mesh = st_p.commit()

	var cm: BoxMesh = BoxMesh.new()
	cm.size = Vector3(1.25, 0.75, 0.12)
	var st_c: SurfaceTool = SurfaceTool.new()
	st_c.begin(Mesh.PRIMITIVE_TRIANGLES)
	st_c.append_from(cm, 0, Transform3D(Basis(), Vector3(0.0, 1.05, 0.0)))
	_chevron_mesh = st_c.commit()

func _init_particles() -> void:
	for i in range(4):
		var gp: GPUParticles3D = GPUParticles3D.new()
		gp.amount = 48
		gp.lifetime = 0.95
		gp.emitting = false
		var pm: ParticleProcessMaterial = ParticleProcessMaterial.new()
		pm.direction = Vector3(0.0, 0.55, -1.0)
		pm.spread = 32.0
		pm.initial_velocity_min = 3.0
		pm.initial_velocity_max = 8.5
		pm.gravity = Vector3(0.0, -4.8, 0.0)
		pm.scale_min = 0.45
		pm.scale_max = 1.65
		pm.color = Color(0.76, 0.68, 0.54, 0.65)
		gp.process_material = pm
		var quad: SphereMesh = SphereMesh.new()
		quad.radius = 0.36
		quad.height = 0.52
		quad.radial_segments = 5
		quad.rings = 3
		var qm: StandardMaterial3D = StandardMaterial3D.new()
		qm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		qm.vertex_color_use_as_albedo = true
		qm.roughness = 0.96
		quad.material = qm
		gp.draw_pass_1 = quad
		add_child(gp)
		_wheel_fx.append(gp)

	_rain_fx = _make_weather_fx(650, Vector3(0.0, -34.0, 0.0), Vector3(0.03, 0.95, 0.03), Color(0.78, 0.86, 0.96, 0.42), 0.7)
	_snow_fx = _make_weather_fx(450, Vector3(0.0, -4.5, 0.0), Vector3(0.14, 0.14, 0.14), Color(0.95, 0.98, 1.0, 0.78), 2.8)

func _make_weather_fx(amount: int, grav: Vector3, sz: Vector3, col: Color, life: float) -> GPUParticles3D:
	var gp: GPUParticles3D = GPUParticles3D.new()
	gp.amount = amount
	gp.lifetime = life
	gp.emitting = false
	var pm: ParticleProcessMaterial = ParticleProcessMaterial.new()
	pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pm.emission_box_extents = Vector3(26.0, 12.0, 26.0)
	pm.gravity = grav
	pm.initial_velocity_min = 0.5
	pm.initial_velocity_max = 1.6
	gp.process_material = pm
	var bm: BoxMesh = BoxMesh.new()
	bm.size = sz
	var m: StandardMaterial3D = StandardMaterial3D.new()
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.albedo_color = col
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	bm.material = m
	gp.draw_pass_1 = bm
	add_child(gp)
	return gp

static func _smooth(x: float) -> float:
	var c: float = clampf(x, 0.0, 1.0)
	return c * c * (3.0 - 2.0 * c)

static func _hash2(ix: int, iz: int) -> float:
	var h: int = int((ix * 374761393 + iz * 668265263) & 0x7fffffff)
	h = int(((h ^ (h >> 13)) * 1274126177) & 0x7fffffff)
	return float((h ^ (h >> 16)) & 0x7fffffff) / 2147483647.0

static func _noise2(x: float, z: float) -> float:
	var s: float = 0.028
	var gx: float = x * s
	var gz: float = z * s
	var ix: int = floori(gx)
	var iz: int = floori(gz)
	var fx: float = _smooth(gx - ix)
	var fz: float = _smooth(gz - iz)
	var a: float = _hash2(ix, iz)
	var b: float = _hash2(ix + 1, iz)
	var c: float = _hash2(ix, iz + 1)
	var d: float = _hash2(ix + 1, iz + 1)
	return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz

static func _mix_surf(a: Dictionary, b: Dictionary, t: float) -> Dictionary:
	var k: float = clampf(t, 0.0, 1.0)
	if k <= 0.001:
		return a
	if k >= 0.999:
		return b
	var out: Dictionary = {}
	for key in ["glanz", "grain", "snow", "rail", "poles", "trees", "rocks", "hs", "dust_rate"]:
		out[key] = lerpf(float(a[key]), float(b[key]), k)
	for ckey in ["road", "rut", "edge", "verge", "hill", "dust"]:
		var ca: Array = a[ckey]
		var cb: Array = b[ckey]
		out[ckey] = [lerpf(ca[0], cb[0], k), lerpf(ca[1], cb[1], k), lerpf(ca[2], cb[2], k)]
	out["id"] = a["id"] if k < 0.5 else b["id"]
	return out

static func profil_z(p: Dictionary, q: float, wx: float, wy: float, m: Dictionary) -> float:
	var d: float = absf(q)
	var halb: float = float(p["halb"])
	var sg: float = 1.0 if q >= 0.0 else -1.0
	var camber: float = float(p.get("camber", 0.0))
	var road_z: float = float(p["z"]) + q * tan(camber)
	if d <= halb:
		var u: float = d / maxf(0.5, halb)
		var crown: float = 0.07 * (1.0 - u * u) - 0.03 * exp(-pow((u - 0.44) / 0.14, 2.0))
		return road_z + crown
	var edge_z: float = float(p["z"]) + sg * halb * tan(camber)
	var out_d: float = d - halb
	var snow: float = float(m["snow"])
	var n1: float = _noise2(wx, wy)
	var n2: float = _noise2(wx * 2.4 + 97.0, wy * 2.4 - 41.0)
	if out_d <= 1.1:
		return edge_z - 0.08 * (out_d / 1.1)
	if out_d <= 3.0:
		var t: float = _smooth((out_d - 1.1) / 1.9)
		return edge_z - 0.08 - (0.30 - 0.45 * snow) * t + 0.06 * n2
	if out_d <= 6.2:
		var t: float = _smooth((out_d - 3.0) / 3.2)
		var bank_h: float = (1.15 + 0.95 * snow) * t * (0.7 + 0.6 * n1)
		return edge_z - (0.38 - 0.45 * snow) * (1.0 - t) + bank_h
	var hs: float = float(m["hs"])
	var t_h: float = minf(1.0, (out_d - 6.2) / 55.0)
	var base_bank: float = 1.15 + 0.95 * snow
	var hill: float = (3.5 + 13.5 * n1 + 3.2 * (n2 - 0.5)) * hs * pow(t_h, 0.88)
	return edge_z + base_bank * (1.0 - 0.35 * t_h) + hill

func clear_stage(seed_val: int = 1234567) -> void:
	_seed = seed_val
	pts.clear()
	for cid in chunks.keys():
		var n: Node3D = chunks[cid]
		if is_instance_valid(n):
			n.queue_free()
	chunks.clear()
	for pn in _poller_nodes:
		if is_instance_valid(pn):
			pn.queue_free()
	_poller_nodes.clear()

func ingest_points(start_idx: int, raw_pts: Array) -> void:
	var idx: int = start_idx
	for arr in raw_pts:
		if typeof(arr) != TYPE_ARRAY or arr.size() < 11:
			continue
		var d: Dictionary = {
			"x": float(arr[0]), "y": float(arr[1]), "z": float(arr[2]),
			"nx": float(arr[3]), "ny": float(arr[4]), "halb": float(arr[5]),
			"surfA": clampi(int(arr[6]), 0, SURFACES.size() - 1),
			"surfB": clampi(int(arr[7]), 0, SURFACES.size() - 1),
			"blend": float(arr[8]), "camber": float(arr[9]), "s": float(arr[10]),
		}
		if idx < pts.size():
			pts[idx] = d
		else:
			pts.append(d)
		idx += 1
	_rebuild_ready_chunks()

func generate_showcase_stage(seed_val: int = 42026) -> void:
	clear_stage(seed_val)
	var rng: RandomNumberGenerator = RandomNumberGenerator.new()
	rng.seed = seed_val
	var cur_x: float = 0.0
	var cur_y: float = 0.0
	var cur_z: float = 0.0
	var cur_h: float = 0.0
	var cur_s: float = 0.0
	for i in range(180):
		var t: float = float(i)
		var kappa: float = sin(t * 0.085) * 0.0085 + cos(t * 0.032) * 0.004
		var grade: float = sin(t * 0.07) * 0.06
		var surf_a: int = 1 if i < 95 else 0
		var surf_b: int = 1 if i < 80 else (0 if i < 130 else 3)
		var blend: float = 1.0 if (i < 80 or (i >= 95 and i < 130)) else _smooth(float(i - 80 if i < 95 else i - 130) / 15.0)
		var fx: float = sin(cur_h)
		var fy: float = -cos(cur_h)
		pts.append({
			"x": cur_x, "y": cur_y, "z": cur_z,
			"nx": -fy, "ny": fx, "halb": 6.8,
			"surfA": surf_a, "surfB": surf_b,
			"blend": blend, "camber": -kappa * 3.0, "s": cur_s,
		})
		cur_h += kappa * DS
		cur_x += fx * DS
		cur_y += fy * DS
		cur_z += grade * DS
		cur_s += DS_M
	_rebuild_ready_chunks()

func _rebuild_ready_chunks() -> void:
	var max_cid: int = int(floor(float(pts.size() - 2) / float(CHUNK_N)))
	for cid in range(0, max_cid):
		if not chunks.has(cid):
			build_chunk(cid)

func prune_behind(car_s: float) -> void:
	var min_cid: int = maxi(0, int(floor(car_s / (CHUNK_N * DS_M))) - 3)
	var drop: Array = []
	for cid in chunks.keys():
		if int(cid) < min_cid:
			drop.append(cid)
	for cid in drop:
		var node: Node3D = chunks[cid]
		if is_instance_valid(node):
			node.queue_free()
		chunks.erase(cid)

func build_chunk(cid: int) -> Node3D:
	var i0: int = cid * CHUNK_N
	var i1: int = mini((cid + 1) * CHUNK_N, pts.size() - 1)
	if i1 - i0 < 2:
		return null

	var qs: Array[float] = [-66.0, -28.0, -11.8, -9.0, -7.8, -6.8, -3.0, 0.0, 3.0, 6.8, 7.8, 9.0, 11.8, 28.0, 66.0]
	var cols: int = qs.size()
	var rows: Array = []
	for i in range(i0, i1 + 1):
		var p: Dictionary = pts[i]
		var sa: Dictionary = SURFACES[int(p["surfA"])]
		var sb: Dictionary = SURFACES[int(p["surfB"])]
		var mix: Dictionary = _mix_surf(sa, sb, float(p["blend"]))
		var h: float = float(p["halb"])
		var row_q: Array[float] = [-66.0, -28.0, -(h + 5.0), -(h + 2.2), -(h + 1.0), -h, -0.44 * h, 0.0, 0.44 * h, h, h + 1.0, h + 2.2, h + 5.0, 28.0, 66.0]
		var rv: Array = []
		for j in range(cols):
			var q: float = row_q[j]
			var wx: float = float(p["x"]) + float(p["nx"]) * q
			var wy: float = float(p["y"]) + float(p["ny"]) * q
			var wz: float = profil_z(p, q, wx, wy, mix)
			var road_mask: float = 1.0 if (j >= 5 and j <= 9) else (0.35 if (j == 4 or j == 10) else 0.0)
			var c_arr: Array
			if j <= 1 or j >= 13:
				c_arr = mix["hill"]
			elif j == 2 or j == 12 or j == 3 or j == 11:
				c_arr = mix["verge"]
			elif j == 4 or j == 10:
				c_arr = [lerpf(mix["edge"][0], mix["verge"][0], 0.65), lerpf(mix["edge"][1], mix["verge"][1], 0.65), lerpf(mix["edge"][2], mix["verge"][2], 0.65)]
			elif j == 5 or j == 9:
				c_arr = mix["edge"]
			elif j == 6 or j == 8:
				c_arr = mix["rut"]
			else:
				c_arr = mix["road"]
			rv.append({
				"pos": Vector3(wx, wz, wy),
				"uv": Vector2(q * 0.085, float(p["s"]) * MASSSTAB * 0.085),
				"col": Color(c_arr[0], c_arr[1], c_arr[2]),
				"cust": Color(float(mix["glanz"]), float(mix["grain"]), float(mix["snow"]), road_mask),
			})
		rows.append({"verts": rv, "p": p, "mix": mix})

	var st: SurfaceTool = SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	st.set_custom_format(0, SurfaceTool.CUSTOM_RGBA_FLOAT)
	for r in range(rows.size() - 1):
		var a_row: Array = rows[r]["verts"]
		var b_row: Array = rows[r + 1]["verts"]
		for c in range(cols - 1):
			var A: Dictionary = a_row[c]
			var B: Dictionary = a_row[c + 1]
			var C: Dictionary = b_row[c + 1]
			var D: Dictionary = b_row[c]
			for v in [A, B, C, A, C, D]:
				st.set_color(v["col"])
				st.set_custom(0, v["cust"])
				st.set_uv(v["uv"])
				st.add_vertex(v["pos"])
	st.generate_normals()
	var ter_mesh: ArrayMesh = st.commit()
	var chunk_node: Node3D = Node3D.new()
	chunk_node.name = "RallyeChunk_%d" % cid
	var ter_inst: MeshInstance3D = MeshInstance3D.new()
	ter_inst.mesh = ter_mesh
	ter_inst.material_override = terrain_mat
	chunk_node.add_child(ter_inst)

	# Dense MultiMesh props: pine/broadleaf trees, rocks, guardrails, bollards, chevrons
	var rng: RandomNumberGenerator = RandomNumberGenerator.new()
	rng.seed = (_seed ^ ((cid + 1) * 2654435761)) & 0x7fffffff
	var pine_xf: Array[Transform3D] = []
	var broad_xf: Array[Transform3D] = []
	var trunk_xf: Array[Transform3D] = []
	var rock_xf: Array[Transform3D] = []
	var pole_xf: Array[Transform3D] = []
	var snow_pole_xf: Array[Transform3D] = []
	var chev_xf: Array[Transform3D] = []

	for r in range(rows.size() - 1):
		var p0: Dictionary = rows[r]["p"]
		var m: Dictionary = rows[r]["mix"]
		var h0: float = float(p0["halb"])
		var fx: float = float(p0["ny"])
		var fy: float = -float(p0["nx"])
		var yaw: float = atan2(fx, fy)

		# Trees on both sides (dense woodland feel!)
		var t_dens: float = float(m["trees"])
		for sg in [-1.0, 1.0]:
			var n_trees: int = 2 if rng.randf() < t_dens else 1
			for _k in range(n_trees):
				if rng.randf() > t_dens:
					continue
				var dist_out: float = h0 + 7.2 + rng.randf() * 44.0
				var q_off: float = sg * dist_out
				var wx: float = float(p0["x"]) + float(p0["nx"]) * q_off + (rng.randf() - 0.5) * 4.0
				var wy: float = float(p0["y"]) + float(p0["ny"]) * q_off + (rng.randf() - 0.5) * 4.0
				var wz: float = profil_z(p0, q_off, wx, wy, m)
				var sc: float = rng.randf_range(0.82, 1.55)
				var basis: Basis = Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3(sc, sc * rng.randf_range(0.92, 1.18), sc))
				var xf: Transform3D = Transform3D(basis, Vector3(wx, wz - 0.2, wy))
				trunk_xf.append(xf)
				if float(m["snow"]) > 0.3 or rng.randf() < 0.62:
					pine_xf.append(xf)
				else:
					broad_xf.append(xf)
			# Roadside mossy rocks
			if rng.randf() < float(m["rocks"]) * 0.45:
				var rq: float = sg * (h0 + 3.8 + rng.randf() * 14.0)
				var rx: float = float(p0["x"]) + float(p0["nx"]) * rq
				var ry: float = float(p0["y"]) + float(p0["ny"]) * rq
				var rz: float = profil_z(p0, rq, rx, ry, m)
				var rsc: float = rng.randf_range(0.65, 2.2)
				rock_xf.append(Transform3D(Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3(rsc, rsc * 0.72, rsc)), Vector3(rx, rz - 0.15, ry)))

		# Snow poles or wooden guide bollards
		var is_snow: bool = float(m["poles"]) > 0.35
		if (is_snow and r % 4 == 0) or (not is_snow and r % 5 == 2):
			for sg in [-1.0, 1.0]:
				var pq: float = sg * (h0 + 1.25)
				var px: float = float(p0["x"]) + float(p0["nx"]) * pq
				var py: float = float(p0["y"]) + float(p0["ny"]) * pq
				var pz: float = profil_z(p0, pq, px, py, m)
				var pxf: Transform3D = Transform3D(Basis(Vector3.UP, yaw), Vector3(px, pz, py))
				if is_snow:
					snow_pole_xf.append(pxf)
				else:
					pole_xf.append(pxf)

		# Corner chevron warning signs
		if absf(float(p0.get("camber", 0.0))) > 0.02 and r % 3 == 0:
			var sg: float = 1.0 if float(p0.get("camber", 0.0)) > 0.0 else -1.0
			var cq: float = sg * (h0 + 2.0)
			var cx: float = float(p0["x"]) + float(p0["nx"]) * cq
			var cy: float = float(p0["y"]) + float(p0["ny"]) * cq
			var cz: float = profil_z(p0, cq, cx, cy, m)
			chev_xf.append(Transform3D(Basis(Vector3.UP, yaw), Vector3(cx, cz, cy)))

	_add_multimesh(chunk_node, _trunk_mesh, trunk_mat, trunk_xf)
	_add_multimesh(chunk_node, _pine_mesh, foliage_mat, pine_xf)
	_add_multimesh(chunk_node, _broad_mesh, foliage_mat, broad_xf)
	_add_multimesh(chunk_node, _rock_mesh, rock_mat, rock_xf)
	_add_multimesh(chunk_node, _pole_mesh, pole_mat, pole_xf)
	_add_multimesh(chunk_node, _pole_mesh, snow_pole_mat, snow_pole_xf)
	_add_multimesh(chunk_node, _chevron_mesh, chevron_mat, chev_xf)

	add_child(chunk_node)
	chunks[cid] = chunk_node
	return chunk_node

func _add_multimesh(parent: Node3D, mesh: Mesh, mat: Material, xfs: Array[Transform3D]) -> void:
	if xfs.is_empty():
		return
	var mm: MultiMesh = MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = mesh
	mm.instance_count = xfs.size()
	for i in range(xfs.size()):
		mm.set_instance_transform(i, xfs[i])
	var mmi: MultiMeshInstance3D = MultiMeshInstance3D.new()
	mmi.multimesh = mm
	mmi.material_override = mat
	parent.add_child(mmi)

func update_fx(car_xform: Transform3D, cam_pos: Vector3, kmh: float, slip: float, surf_id: String, wet: float, snow: float, knocked_pollers: Array) -> void:
	terrain_mat.set_shader_parameter("wetness", clampf(wet, 0.0, 1.0))
	terrain_mat.set_shader_parameter("snow_cover", clampf(snow, 0.0, 1.0))
	foliage_mat.set_shader_parameter("snow_amount", clampf(snow, 0.0, 1.0))
	foliage_mat.set_shader_parameter("wind_strength", lerpf(0.24, 0.85, clampf(wet, 0.0, 1.0)))

	_rain_fx.global_position = cam_pos + Vector3(0.0, 10.0, 0.0)
	_rain_fx.emitting = (wet > 0.15 and snow < 0.35)
	_snow_fx.global_position = cam_pos + Vector3(0.0, 8.0, 0.0)
	_snow_fx.emitting = (snow > 0.15)

	var dust_col: Color = Color(0.76, 0.68, 0.54, 0.68)
	var rate: float = 1.0
	for s in SURFACES:
		if s["id"] == surf_id:
			var dc: Array = s["dust"]
			dust_col = Color(dc[0], dc[1], dc[2], 0.72)
			rate = float(s["dust_rate"])
			break
	if wet > 0.35:
		dust_col = dust_col.lerp(Color(0.72, 0.78, 0.86, 0.62), 0.55)
		rate = maxf(rate, 1.2)

	var intensity: float = clampf((kmh / 65.0 + slip * 1.4) * rate * 0.6, 0.0, 1.0)
	var offsets: Array[Vector3] = [
		Vector3(1.25, 0.35, 2.2), Vector3(-1.25, 0.35, 2.2),
		Vector3(1.25, 0.35, -2.2), Vector3(-1.25, 0.35, -2.2),
	]
	for i in range(4):
		var gp: GPUParticles3D = _wheel_fx[i]
		gp.global_position = car_xform * offsets[i]
		gp.emitting = (kmh > 14.0 and intensity > 0.12)
		var pm: ParticleProcessMaterial = gp.process_material as ParticleProcessMaterial
		if pm != null:
			pm.color = dust_col
			pm.direction = -(car_xform.basis.z).normalized() + Vector3(0.0, 0.42 + intensity * 0.3, 0.0)
			pm.initial_velocity_min = 2.0 + intensity * 3.0
			pm.initial_velocity_max = 5.0 + intensity * 7.5

	# Knocked flying bollards
	while _poller_nodes.size() < knocked_pollers.size():
		var mi: MeshInstance3D = MeshInstance3D.new()
		mi.mesh = _pole_mesh
		mi.material_override = pole_mat
		add_child(mi)
		_poller_nodes.append(mi)
	for i in range(_poller_nodes.size()):
		var mi: MeshInstance3D = _poller_nodes[i]
		if i < knocked_pollers.size() and typeof(knocked_pollers[i]) == TYPE_ARRAY and knocked_pollers[i].size() >= 7:
			var a: Array = knocked_pollers[i]
			mi.visible = true
			mi.global_position = Vector3(float(a[0]), float(a[1]), float(a[2]))
			mi.rotation = Vector3(float(a[3]), float(a[4]), float(a[5]))
			mi.material_override = chevron_mat if str(a[6]) == "chevron" else (snow_pole_mat if str(a[6]) == "schnee" else pole_mat)
		else:
			mi.visible = false
