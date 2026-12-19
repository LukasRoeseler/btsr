class_name WorldEnvironmentFX
extends Node

## Vulkan Forward+ lighting, Physical Sky, ACES Tonemapping, SSAO, SSIL, SSR,
## Volumetric Fog, optional SDFGI (Cinematic), and 4 live-switchable presets:
## Hoch | Ultra | Cinematic | VR 90Hz

const PRESETS := ["Hoch", "Ultra", "Cinematic", "VR 90Hz"]

var current_preset_idx: int = 1 # Ultra default
var world_env: WorldEnvironment
var env: Environment
var sky_mat: PhysicalSkyMaterial
var sun: DirectionalLight3D

var _cur_tz: String = "tag"
var _cur_wet: float = 0.0
var _cur_fog_col: Color = Color(0.70, 0.78, 0.88)

func _ready() -> void:
	world_env = WorldEnvironment.new()
	env = Environment.new()
	var sky: Sky = Sky.new()
	sky_mat = PhysicalSkyMaterial.new()
	sky_mat.rayleigh_coefficient = 2.1
	sky_mat.mie_coefficient = 0.008
	sky_mat.mie_eccentricity = 0.78
	sky_mat.turbidity = 4.2
	sky.sky_material = sky_mat
	env.sky = sky
	env.background_mode = Environment.BG_SKY
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_sky_contribution = 0.85
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_ACES
	env.tonemap_exposure = 1.05
	env.glow_enabled = true
	env.glow_intensity = 0.42
	env.glow_bloom = 0.08
	env.fog_enabled = true
	env.fog_density = 0.0014
	env.fog_sky_affect = 0.25
	world_env.environment = env
	add_child(world_env)

	sun = DirectionalLight3D.new()
	sun.name = "SunLight"
	sun.shadow_enabled = true
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
	sun.directional_shadow_max_distance = 220.0
	sun.directional_shadow_blend_splits = true
	sun.rotation_degrees = Vector3(-42.0, -32.0, 0.0)
	add_child(sun)

	apply_preset(PRESETS[current_preset_idx])

func cycle_preset() -> String:
	current_preset_idx = (current_preset_idx + 1) % PRESETS.size()
	var p: String = PRESETS[current_preset_idx]
	apply_preset(p)
	return p

func get_preset_name() -> String:
	return PRESETS[current_preset_idx]

func apply_preset(preset_name: String) -> void:
	var idx: int = PRESETS.find(preset_name)
	if idx >= 0:
		current_preset_idx = idx
	match preset_name:
		"Hoch":
			env.ssao_enabled = true
			env.ssao_intensity = 1.2
			env.ssil_enabled = false
			env.ssr_enabled = false
			env.sdfgi_enabled = false
			env.volumetric_fog_enabled = false
			sun.directional_shadow_max_distance = 160.0
		"Ultra":
			env.ssao_enabled = true
			env.ssao_intensity = 1.65
			env.ssil_enabled = true
			env.ssil_intensity = 0.55
			env.ssr_enabled = true
			env.ssr_max_steps = 48
			env.sdfgi_enabled = false
			env.volumetric_fog_enabled = true
			env.volumetric_fog_density = 0.0045
			env.volumetric_fog_length = 180.0
			sun.directional_shadow_max_distance = 240.0
		"Cinematic":
			env.ssao_enabled = true
			env.ssao_intensity = 1.85
			env.ssil_enabled = true
			env.ssil_intensity = 0.72
			env.ssr_enabled = true
			env.ssr_max_steps = 64
			env.sdfgi_enabled = true
			env.sdfgi_use_occlusion = true
			env.volumetric_fog_enabled = true
			env.volumetric_fog_density = 0.006
			env.volumetric_fog_length = 220.0
			sun.directional_shadow_max_distance = 300.0
		"VR 90Hz":
			env.ssao_enabled = false
			env.ssil_enabled = false
			env.ssr_enabled = false
			env.sdfgi_enabled = false
			env.volumetric_fog_enabled = false
			sun.directional_shadow_max_distance = 140.0
	_apply_lighting()

func update_weather(tz_id: String, wetness: float, fog_col_arr: Variant) -> void:
	_cur_tz = tz_id if not tz_id.is_empty() else "tag"
	_cur_wet = clampf(wetness, 0.0, 1.0)
	if typeof(fog_col_arr) == TYPE_ARRAY and fog_col_arr.size() >= 3:
		_cur_fog_col = Color(float(fog_col_arr[0]), float(fog_col_arr[1]), float(fog_col_arr[2]))
	_apply_lighting()

func _apply_lighting() -> void:
	var wet: float = _cur_wet
	match _cur_tz:
		"nacht":
			sun.rotation_degrees = Vector3(-12.0, -40.0, 0.0)
			sun.light_color = Color(0.56, 0.68, 0.95)
			sun.light_energy = 0.24
			sky_mat.turbidity = 2.5
			env.ambient_light_energy = 0.35
			env.tonemap_exposure = 1.35
			env.fog_light_color = Color(0.08, 0.11, 0.18)
		"abend":
			sun.rotation_degrees = Vector3(-11.0, -68.0, 0.0)
			sun.light_color = Color(1.0, 0.62, 0.34)
			sun.light_energy = lerpf(2.2, 0.9, wet)
			sky_mat.turbidity = lerpf(6.5, 11.0, wet)
			env.ambient_light_energy = 0.85
			env.tonemap_exposure = 1.08
			env.fog_light_color = _cur_fog_col.lerp(Color(0.92, 0.58, 0.38), 0.45)
		"morgen":
			sun.rotation_degrees = Vector3(-16.0, 52.0, 0.0)
			sun.light_color = Color(1.0, 0.80, 0.62)
			sun.light_energy = lerpf(2.3, 1.0, wet)
			sky_mat.turbidity = lerpf(5.5, 10.0, wet)
			env.ambient_light_energy = 0.92
			env.tonemap_exposure = 1.05
			env.fog_light_color = _cur_fog_col.lerp(Color(0.86, 0.78, 0.72), 0.35)
		_:
			sun.rotation_degrees = Vector3(-42.0, -32.0, 0.0)
			sun.light_color = Color(1.0, 0.95, 0.86).lerp(Color(0.76, 0.82, 0.90), wet * 0.65)
			sun.light_energy = lerpf(2.75, 1.15, wet)
			sky_mat.turbidity = lerpf(3.8, 12.0, wet)
			env.ambient_light_energy = lerpf(1.0, 0.75, wet)
			env.tonemap_exposure = lerpf(1.02, 1.14, wet)
			env.fog_light_color = _cur_fog_col.lerp(Color(0.54, 0.59, 0.66), wet * 0.55)
	env.fog_density = lerpf(0.0012, 0.0042, wet)
	env.volumetric_fog_albedo = env.fog_light_color
	env.volumetric_fog_density = lerpf(0.0038, 0.0095, wet)
