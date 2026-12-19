shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back, diffuse_burley, specular_schlick_ggx;

// Vulkan Forward+ Multi-Biome Rallye Terrain Shader
// Reads real OmegaSim textures (asphalt, gravel, grass, concrete + normal maps)
// Vertex COLOR.rgb = biome base tint (road/rut/shoulder/verge/hill)
// Vertex CUSTOM0.x = road surface spec/glanz mask, CUSTOM0.y = gravel/grain mask,
// Vertex CUSTOM0.z = snow mask (0..1), CUSTOM0.w = road mask (1 on road, 0 on verge/hill)

uniform sampler2D tex_asphalt : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_asphalt_n : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_kies : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_kies_n : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_rasen : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_beton : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_beton_n : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;

uniform float wetness : hint_range(0.0, 1.0) = 0.0;
uniform float snow_cover : hint_range(0.0, 1.0) = 0.0;
uniform float tex_scale = 0.14;
uniform float cliff_scale = 0.08;

varying vec3 v_world_pos;
varying vec3 v_world_nrm;
varying vec4 v_biome; // x=glanz, y=grain, z=snow, w=road

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float vnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	float a = hash21(i);
	float b = hash21(i + vec2(1.0, 0.0));
	float c = hash21(i + vec2(0.0, 1.0));
	float d = hash21(i + vec2(1.0, 1.0));
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void vertex() {
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_world_nrm = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_biome = vec4(CUSTOM0.x, CUSTOM0.y, CUSTOM0.z, CUSTOM0.w);
}

void fragment() {
	vec2 uv_road = UV * 1.45;
	vec2 uv_macro = v_world_pos.xz * 0.018;
	vec2 uv_world = v_world_pos.xz * tex_scale;
	float macro_n = vnoise(uv_macro);
	float detail_n = vnoise(v_world_pos.xz * 0.35 + vec2(11.3, 7.1));
	float puddle_n = smoothstep(0.46, 0.72, vnoise(v_world_pos.xz * 0.14 + vec2(4.7, -9.2)));

	// Sample real OmegaSim PBR maps
	vec3 col_asph = texture(tex_asphalt, uv_road).rgb;
	vec3 nrm_asph = texture(tex_asphalt_n, uv_road).rgb;
	vec3 col_kies = texture(tex_kies, uv_road * 1.25).rgb;
	vec3 nrm_kies = texture(tex_kies_n, uv_road * 1.25).rgb;
	vec3 col_rasen = texture(tex_rasen, uv_world * 0.72).rgb;
	vec3 col_beton = texture(tex_beton, v_world_pos.xz * cliff_scale).rgb;
	vec3 nrm_beton = texture(tex_beton_n, v_world_pos.xz * cliff_scale).rgb;

	// Blend road textures by grain & snow attributes
	float road_mask = clamp(v_biome.w, 0.0, 1.0);
	float grain = clamp(v_biome.y * 1.85, 0.0, 1.0);
	float snow_m = clamp(max(v_biome.z, snow_cover * 0.65), 0.0, 1.0);

	vec3 road_tex = mix(col_asph, col_kies, grain);
	vec3 road_nrm = mix(nrm_asph, nrm_kies, grain);
	// Modulate base biome vertex color with texture detail (avoids flat look while preserving exact biome tint)
	float road_luma = dot(road_tex, vec3(0.299, 0.587, 0.114));
	vec3 road_col = COLOR.rgb * mix(0.62, 1.48, clamp(road_luma * 1.35, 0.0, 1.0));

	// Verge / grass / mountain variation with macro anti-tiling
	float grass_luma = dot(col_rasen, vec3(0.299, 0.587, 0.114));
	vec3 verge_col = COLOR.rgb * mix(0.68, 1.38, clamp(grass_luma * 1.45, 0.0, 1.0));
	verge_col *= mix(0.84, 1.14, macro_n);

	vec3 base_col = mix(verge_col, road_col, road_mask);

	// Steep slope cliff rock blend
	float slope = clamp(1.0 - abs(v_world_nrm.y), 0.0, 1.0);
	float cliff_mask = smoothstep(0.22, 0.52, slope) * (1.0 - road_mask * 0.9);
	vec3 cliff_col = col_beton * vec3(0.76, 0.72, 0.68) * mix(0.78, 1.15, detail_n);
	base_col = mix(base_col, cliff_col, cliff_mask);

	// Dynamic rain wetness & puddles on road surface
	float wet_here = wetness * (0.35 + 0.65 * puddle_n * road_mask);
	base_col *= mix(1.0, 0.58, wet_here);

	// Snow micro-glint
	float glint = pow(clamp(detail_n * macro_n * 1.6, 0.0, 1.0), 10.0) * snow_m * 0.45;
	base_col += vec3(glint);

	float rough = mix(0.92, mix(0.62, 0.88, grain), road_mask);
	rough = mix(rough, 0.86, cliff_mask);
	rough = mix(rough, 0.34, snow_m * (1.0 - grain * 0.35));
	rough = mix(rough, clamp(0.10 + (1.0 - puddle_n) * 0.22, 0.08, 0.42), wet_here);
	rough = mix(rough, 0.14, v_biome.x * 0.65 * road_mask);

	ALBEDO = base_col;
	ROUGHNESS = clamp(rough, 0.06, 0.98);
	METALLIC = mix(0.0, 0.06, wet_here);
	SPECULAR = mix(0.35, 0.82, max(wet_here, v_biome.x * road_mask));

	vec3 n_out = mix(vec3(0.5, 0.5, 1.0), road_nrm, road_mask * (0.85 - wet_here * 0.45));
	n_out = mix(n_out, nrm_beton, cliff_mask * 0.85);
	NORMAL_MAP = n_out;
	NORMAL_MAP_DEPTH = mix(0.75, 1.35, max(grain * road_mask, cliff_mask));
}
