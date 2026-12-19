class_name TrackRenderer
extends Node3D

## Builds PBR road ribbon + kerbs + ground + real circuit scenery (szene.bin/szene.json)
## for Carrera Hybrid built tracks and real circuits (Hockenheim, Nordschleife, Zolder, Sachsenring, Meppen).

var _road_node: Node3D = null
var _scenery_node: Node3D = null

func clear_track() -> void:
	if _road_node != null and is_instance_valid(_road_node):
		_road_node.queue_free()
	_road_node = null
	if _scenery_node != null and is_instance_valid(_scenery_node):
		_scenery_node.queue_free()
	_scenery_node = null

func build_track(frei_id: String, half_w: float, closed: bool, pts: Array) -> void:
	clear_track()
	_road_node = Node3D.new()
	_road_node.name = "TrackRoot"
	add_child(_road_node)

	# Ground plane with real OmegaSim texture
	var g_mesh: PlaneMesh = PlaneMesh.new()
	g_mesh.size = Vector2(3600.0, 3600.0)
	var g_mat: StandardMaterial3D = StandardMaterial3D.new()
	g_mat.roughness = 0.92
	var is_real: bool = not frei_id.is_empty()
	var g_tex: Texture2D = OmegaSimMeshLoader.load_texture_rel("img/tex/rasen.webp" if is_real else "img/tex/eiche.webp")
	if g_tex != null:
		g_mat.albedo_texture = g_tex
		g_mat.uv1_scale = Vector3(120.0, 120.0, 1.0)
	else:
		g_mat.albedo_color = Color(0.20, 0.30, 0.14) if is_real else Color(0.36, 0.25, 0.16)
	var g_inst: MeshInstance3D = MeshInstance3D.new()
	g_inst.mesh = g_mesh
	g_inst.material_override = g_mat
	g_inst.position = Vector3(0.0, -0.15, 0.0)
	_road_node.add_child(g_inst)

	# Road ribbon mesh
	if pts.size() >= 3:
		var st: SurfaceTool = SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		var count: int = pts.size()
		var segs: int = count if closed else count - 1
		var dist: float = 0.0
		for i in range(segs):
			var a: Array = pts[i]
			var b: Array = pts[(i + 1) % count]
			if a.size() < 5 or b.size() < 5:
				continue
			var pa: Vector3 = Vector3(float(a[0]), float(a[2]) + 0.02, float(a[1]))
			var pb: Vector3 = Vector3(float(b[0]), float(b[2]) + 0.02, float(b[1]))
			var na: Vector3 = Vector3(float(a[3]), 0.0, float(a[4])).normalized() * half_w
			var nb: Vector3 = Vector3(float(b[3]), 0.0, float(b[4])).normalized() * half_w
			var seg_len: float = pa.distance_to(pb)
			var u0: float = dist * 0.08
			var u1: float = (dist + seg_len) * 0.08
			dist += seg_len
			var aL: Vector3 = pa - na
			var aR: Vector3 = pa + na
			var bL: Vector3 = pb - nb
			var bR: Vector3 = pb + nb
			st.set_uv(Vector2(0.0, u0)); st.add_vertex(aL)
			st.set_uv(Vector2(1.0, u0)); st.add_vertex(aR)
			st.set_uv(Vector2(1.0, u1)); st.add_vertex(bR)
			st.set_uv(Vector2(0.0, u0)); st.add_vertex(aL)
			st.set_uv(Vector2(1.0, u1)); st.add_vertex(bR)
			st.set_uv(Vector2(0.0, u1)); st.add_vertex(bL)
		st.generate_normals()
		var rm: StandardMaterial3D = StandardMaterial3D.new()
		var r_tex: Texture2D = OmegaSimMeshLoader.load_texture_rel("img/tex/asphalt.webp")
		if r_tex != null:
			rm.albedo_texture = r_tex
		rm.albedo_color = Color(0.24, 0.24, 0.26) if is_real else Color(0.11, 0.12, 0.14)
		rm.roughness = 0.62 if is_real else 0.36
		var r_nrm: Texture2D = OmegaSimMeshLoader.load_texture_rel("img/tex/asphalt_n.webp")
		if is_real and r_nrm != null:
			rm.normal_enabled = true
			rm.normal_texture = r_nrm
		var ri: MeshInstance3D = MeshInstance3D.new()
		ri.mesh = st.commit()
		ri.material_override = rm
		_road_node.add_child(ri)

	# Load real circuit 3D scenery if present (Hockenheim, Nordschleife, Zolder, Sachsenring, Meppen)
	if is_real:
		var sc: Dictionary = OmegaSimMeshLoader.load_circuit_scenery(frei_id)
		if bool(sc.get("ok", false)):
			_scenery_node = sc["node"]
			add_child(_scenery_node)
