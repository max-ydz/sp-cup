import math
import random
import bpy
import bmesh

MODELS_DIR = "/Users/maxence/Documents/sp-cup/client/public/models"
BLEND_PATH = "/Users/maxence/Documents/sp-cup/blender/sp_cup_scene.blend"

vl = bpy.context.view_layer

def unexclude(col_name):
    if col_name in vl.layer_collection.children:
        vl.layer_collection.children[col_name].exclude = False
    col = bpy.data.collections.get(col_name)
    if col:
        col.hide_viewport = False
        col.hide_render = False
    return col

def exclude(col_name):
    if col_name in vl.layer_collection.children:
        vl.layer_collection.children[col_name].exclude = True

def ensure_collection(name):
    col = bpy.data.collections.get(name)
    if col:
        for obj in list(col.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
    else:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    unexclude(name)
    return col

def link_only(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)

def make_mat(name, color, roughness=0.6, metallic=0.0):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    if "Base Color" in bsdf.inputs:
        bsdf.inputs["Base Color"].default_value = color
    if "Roughness" in bsdf.inputs:
        bsdf.inputs["Roughness"].default_value = roughness
    if "Metallic" in bsdf.inputs:
        bsdf.inputs["Metallic"].default_value = metallic
    mat.diffuse_color = color
    return mat

def make_pixel_tex_mat(name, img):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    for n in list(nt.nodes):
        if n.type == "TEX_IMAGE":
            nt.nodes.remove(n)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Closest"
    if "Base Color" in bsdf.inputs:
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if "Roughness" in bsdf.inputs:
        bsdf.inputs["Roughness"].default_value = 0.78
    return mat

def add_box(name, size, loc, mat_name, col, parent=None, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, 0), rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(bpy.data.materials[mat_name])
    link_only(obj, col)
    if parent:
        obj.parent = parent
    obj.location = loc
    return obj

def add_uv_box(name, size, loc, mat, col, face_rects, tex_size=64, parent=None):
    """Create a box with explicit per-face UV rectangles (u0, v0, u1, v1) in pixel coords (0..tex_size, top-down)."""
    hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # 8 vertices
    v = [
        bm.verts.new((-hx, -hy, -hz)),  # 0: -X -Y -Z (front-bottom-left)
        bm.verts.new((+hx, -hy, -hz)),  # 1: +X -Y -Z (front-bottom-right)
        bm.verts.new((+hx, +hy, -hz)),  # 2: +X +Y -Z (back-bottom-right)
        bm.verts.new((-hx, +hy, -hz)),  # 3: -X +Y -Z (back-bottom-left)
        bm.verts.new((-hx, -hy, +hz)),  # 4: -X -Y +Z (front-top-left)
        bm.verts.new((+hx, -hy, +hz)),  # 5: +X -Y +Z (front-top-right)
        bm.verts.new((+hx, +hy, +hz)),  # 6: +X +Y +Z (back-top-right)
        bm.verts.new((-hx, +hy, +hz)),  # 7: -X +Y +Z (back-top-left)
    ]

    faces_def = [
        ("front",  (v[0], v[1], v[5], v[4])),  # -Y
        ("back",   (v[2], v[3], v[7], v[6])),  # +Y
        ("left",   (v[3], v[0], v[4], v[7])),  # -X
        ("right",  (v[1], v[2], v[6], v[5])),  # +X
        ("top",    (v[4], v[5], v[6], v[7])),  # +Z
        ("bottom", (v[3], v[2], v[1], v[0])),  # -Z
    ]

    for key, verts in faces_def:
        f = bm.faces.new(verts)
        x0, y0, x1, y1 = face_rects.get(key, face_rects["default"])
        u0, u1 = x0 / tex_size, x1 / tex_size
        # Image pixels in Blender: row 0 is bottom, so convert top-down y -> 1 - y/tex_size
        v_top = 1.0 - (y0 / tex_size)
        v_bot = 1.0 - (y1 / tex_size)
        coords = [(u0, v_bot), (u1, v_bot), (u1, v_top), (u0, v_top)]
        for loop, uv in zip(f.loops, coords):
            loop[uv_layer].uv = uv

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    link_only(obj, col)
    if parent:
        obj.parent = parent
    obj.location = loc
    return obj

def export_collection(col_name, filename, apply_modifiers=False):
    col = unexclude(col_name)
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="DESELECT")
    for obj in col.objects:
        obj.hide_set(False)
        obj.select_set(True)
    filepath = f"{MODELS_DIR}/{filename}"
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=apply_modifiers,
    )
    bpy.ops.object.select_all(action="DESELECT")
    print(f"Exported {filepath}")


# ==============================================================================
# 1. MOVE DOOR NEXT TO CHALKBOARD IN Col_Classroom
# ==============================================================================
col_room = unexclude("Col_Classroom")
for old_name in ("DoorFrame", "DoorLeaf", "DoorWindow", "DoorHandle", "DoorFrameTop", "DoorFrameL", "DoorFrameR", "ClassroomDoorPivot"):
    old = bpy.data.objects.get(old_name)
    if old:
        bpy.data.objects.remove(old, do_unlink=True)

# Front wall is at Y_bl = +3.2, chalkboard ends at X = +3.725. Place door at X = +5.4, Y = +3.03
add_box("DoorFrameTop", (1.42, 0.16, 0.12), (5.40, 3.03, 2.40), "Mat_WoodTrim", col_room)
add_box("DoorFrameL", (0.10, 0.16, 2.40), (4.74, 3.03, 1.20), "Mat_WoodTrim", col_room)
add_box("DoorFrameR", (0.10, 0.16, 2.40), (6.06, 3.03, 1.20), "Mat_WoodTrim", col_room)

door_pivot = bpy.data.objects.new("ClassroomDoorPivot", None)
door_pivot.location = (4.81, 3.00, 0.0)
link_only(door_pivot, col_room)

add_box("DoorLeaf", (1.18, 0.07, 2.34), (0.59, 0.0, 1.17), "Mat_OakDesk", col_room, parent=door_pivot)
add_box("DoorWindow", (0.42, 0.09, 0.56), (0.62, 0.0, 1.65), "Mat_WindowSky", col_room, parent=door_pivot)
add_box("DoorHandle", (0.14, 0.14, 0.04), (1.03, -0.02, 1.05), "Mat_Brass", col_room, parent=door_pivot)

export_collection("Col_Classroom", "classroom.glb", apply_modifiers=False)


# ==============================================================================
# 2. BUILD PIGEON (Col_Pigeon) -> pigeon.glb (facing +Y_bl)
# ==============================================================================
mat_pigeon_grey = make_mat("Mat_PigeonGrey", (0.56, 0.59, 0.64, 1.0), roughness=0.75)
mat_pigeon_dark = make_mat("Mat_PigeonDark", (0.24, 0.27, 0.32, 1.0), roughness=0.72)
mat_pigeon_neck = make_mat("Mat_PigeonNeck", (0.22, 0.52, 0.44, 1.0), roughness=0.45, metallic=0.15)
mat_pigeon_beak = make_mat("Mat_PigeonBeak", (0.94, 0.55, 0.12, 1.0), roughness=0.5)
mat_white_pure = make_mat("Mat_PureWhite", (0.98, 0.98, 0.98, 1.0), roughness=0.4)
mat_black_pure = make_mat("Mat_PureBlack", (0.04, 0.04, 0.05, 1.0), roughness=0.2)

col_pig = ensure_collection("Col_Pigeon")

# Body & tail
bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.12, location=(0, 0, 0))
p_body = bpy.context.active_object
p_body.name = "PigeonBody"
p_body.scale = (0.88, 1.45, 0.95)
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
p_body.data.materials.append(mat_pigeon_grey)
link_only(p_body, col_pig)

add_box("PigeonTail", (0.14, 0.22, 0.04), (0.0, -0.22, -0.02), "Mat_PigeonDark", col_pig, rot=(-0.22, 0, 0))
add_box("PigeonNeck", (0.12, 0.12, 0.12), (0.0, 0.12, 0.11), "Mat_PigeonNeck", col_pig)
add_box("PigeonHead", (0.11, 0.12, 0.11), (0.0, 0.16, 0.21), "Mat_PigeonGrey", col_pig)
add_box("PigeonBeak", (0.036, 0.075, 0.032), (0.0, 0.245, 0.20), "Mat_PigeonBeak", col_pig)
add_box("PigeonEyeWhiteL", (0.015, 0.032, 0.032), (-0.056, 0.18, 0.225), "Mat_PureWhite", col_pig)
add_box("PigeonEyeWhiteR", (0.015, 0.032, 0.032), (0.056, 0.18, 0.225), "Mat_PureWhite", col_pig)
add_box("PigeonEyeL", (0.016, 0.018, 0.018), (-0.058, 0.182, 0.225), "Mat_PureBlack", col_pig)
add_box("PigeonEyeR", (0.016, 0.018, 0.018), (0.058, 0.182, 0.225), "Mat_PureBlack", col_pig)
add_box("PigeonFootL", (0.025, 0.07, 0.02), (-0.045, 0.02, -0.12), "Mat_PigeonBeak", col_pig)
add_box("PigeonFootR", (0.025, 0.07, 0.02), (0.045, 0.02, -0.12), "Mat_PigeonBeak", col_pig)

# Articulated WingL & WingR
wing_l = bpy.data.objects.new("WingL", None)
wing_l.location = (-0.095, 0.02, 0.05)
link_only(wing_l, col_pig)
add_box("WingL_Mesh", (0.28, 0.18, 0.032), (-0.14, -0.02, 0.0), "Mat_PigeonDark", col_pig, parent=wing_l)

wing_r = bpy.data.objects.new("WingR", None)
wing_r.location = (0.095, 0.02, 0.05)
link_only(wing_r, col_pig)
add_box("WingR_Mesh", (0.28, 0.18, 0.032), (0.14, -0.02, 0.0), "Mat_PigeonDark", col_pig, parent=wing_r)

export_collection("Col_Pigeon", "pigeon.glb", apply_modifiers=False)
exclude("Col_Pigeon")


# ==============================================================================
# 3. BUILD DIRECTOR ALEX (Col_DirectorAlex) -> director_alex.glb (facing -Y_bl)
# ==============================================================================
img_alex = bpy.data.images.get("AlexTex") or bpy.data.images.new("AlexTex", width=64, height=64)
px_alex = [0.0] * (64 * 64 * 4)

def fill_rect(px, w, h, x0, y0, x1, y1, rgba):
    """Fill pixel rect in top-down coordinates (x0..x1, y0..y1)."""
    for py in range(max(0, y0), min(h, y1)):
        row = h - 1 - py
        for px_i in range(max(0, x0), min(w, x1)):
            idx = (row * w + px_i) * 4
            px[idx:idx+4] = rgba

# Regions in 64x64 atlas (top-down):
# (0,0)-(16,16): Face front (8x8 mapped inside 0..16)
# (16,0)-(32,16): Ginger hair
# (32,0)-(48,16): Olive green shirt
# (48,0)-(64,16): Dark olive shirt shading + belt
# (0,16)-(16,32): Skin
# (16,16)-(32,32): Brown pants
# (32,16)-(48,32): Grey boots
SKIN = (0.96, 0.78, 0.65, 1.0)
SKIN_SHADE = (0.87, 0.67, 0.54, 1.0)
HAIR = (0.82, 0.42, 0.14, 1.0)
HAIR_DARK = (0.64, 0.29, 0.08, 1.0)
EYE_WHITE = (0.98, 0.98, 0.98, 1.0)
EYE_GREEN = (0.22, 0.62, 0.28, 1.0)
MOUTH = (0.76, 0.42, 0.40, 1.0)
SHIRT = (0.38, 0.56, 0.26, 1.0)
SHIRT_DARK = (0.29, 0.44, 0.19, 1.0)
BELT = (0.28, 0.18, 0.10, 1.0)
PANTS = (0.34, 0.24, 0.17, 1.0)
BOOTS = (0.36, 0.38, 0.42, 1.0)
GLASSES = (0.10, 0.12, 0.16, 1.0)

fill_rect(px_alex, 64, 64, 0, 0, 16, 16, SKIN)
# Hair bangs on face (2x top rows = 4px)
fill_rect(px_alex, 64, 64, 0, 0, 16, 4, HAIR)
fill_rect(px_alex, 64, 64, 0, 4, 4, 6, HAIR_DARK)
fill_rect(px_alex, 64, 64, 12, 4, 16, 6, HAIR_DARK)
# Eyes (row 8..10) + principal glasses bridge
fill_rect(px_alex, 64, 64, 2, 8, 4, 10, EYE_WHITE)
fill_rect(px_alex, 64, 64, 4, 8, 6, 10, EYE_GREEN)
fill_rect(px_alex, 64, 64, 10, 8, 12, 10, EYE_GREEN)
fill_rect(px_alex, 64, 64, 12, 8, 14, 10, EYE_WHITE)
fill_rect(px_alex, 64, 64, 6, 8, 10, 9, GLASSES)
# Mouth
fill_rect(px_alex, 64, 64, 6, 12, 10, 14, MOUTH)

# Hair block (16,0)-(32,16)
fill_rect(px_alex, 64, 64, 16, 0, 32, 16, HAIR)
fill_rect(px_alex, 64, 64, 18, 2, 24, 8, HAIR_DARK)
fill_rect(px_alex, 64, 64, 26, 8, 30, 14, HAIR_DARK)

# Shirt block (32,0)-(48,16)
fill_rect(px_alex, 64, 64, 32, 0, 48, 16, SHIRT)
fill_rect(px_alex, 64, 64, 32, 13, 48, 16, BELT)
fill_rect(px_alex, 64, 64, 36, 0, 44, 3, SKIN_SHADE)

# Sleeve / Shirt dark (48,0)-(64,16)
fill_rect(px_alex, 64, 64, 48, 0, 64, 8, SHIRT)
fill_rect(px_alex, 64, 64, 48, 8, 64, 16, SKIN)

# Skin (0,16)-(16,32)
fill_rect(px_alex, 64, 64, 0, 16, 16, 32, SKIN)

# Pants & boots (16,16)-(32,32)
fill_rect(px_alex, 64, 64, 16, 16, 32, 28, PANTS)
fill_rect(px_alex, 64, 64, 16, 28, 32, 32, BOOTS)

img_alex.pixels = px_alex
img_alex.pack()
mat_alex = make_pixel_tex_mat("Mat_AlexPixel", img_alex)

col_alex = ensure_collection("Col_DirectorAlex")

alex_uv_head = {
    "front": (0, 0, 16, 16),
    "default": (16, 0, 32, 16),
}
alex_uv_torso = {
    "front": (32, 0, 48, 16),
    "default": (32, 0, 48, 13),
}
alex_uv_arm = {
    "default": (48, 0, 64, 16),
}
alex_uv_leg = {
    "default": (16, 16, 32, 32),
}

# Total height ~1.85m: legs 0.70m, torso 0.68m (Z=0.70..1.38), head 0.45m (Z=1.38..1.83)
alex_head = bpy.data.objects.new("AlexHead", None)
alex_head.location = (0.0, 0.0, 1.38)
link_only(alex_head, col_alex)
add_uv_box("AlexHead_Mesh", (0.45, 0.45, 0.45), (0.0, 0.0, 0.225), mat_alex, col_alex, alex_uv_head, parent=alex_head)
# Side ponytail
add_uv_box("AlexPonytail", (0.12, 0.14, 0.26), (-0.25, 0.12, 0.15), mat_alex, col_alex, {"default": (16, 0, 32, 16)}, parent=alex_head)

add_uv_box("AlexTorso", (0.46, 0.24, 0.68), (0.0, 0.0, 1.04), mat_alex, col_alex, alex_uv_torso)

alex_arm_l = bpy.data.objects.new("AlexArmL", None)
alex_arm_l.location = (-0.31, 0.0, 1.32)
link_only(alex_arm_l, col_alex)
add_uv_box("AlexArmL_Mesh", (0.17, 0.22, 0.66), (0.0, 0.0, -0.27), mat_alex, col_alex, alex_uv_arm, parent=alex_arm_l)

alex_arm_r = bpy.data.objects.new("AlexArmR", None)
alex_arm_r.location = (0.31, 0.0, 1.32)
link_only(alex_arm_r, col_alex)
add_uv_box("AlexArmR_Mesh", (0.17, 0.22, 0.66), (0.0, 0.0, -0.27), mat_alex, col_alex, alex_uv_arm, parent=alex_arm_r)

alex_leg_l = bpy.data.objects.new("AlexLegL", None)
alex_leg_l.location = (-0.115, 0.0, 0.70)
link_only(alex_leg_l, col_alex)
add_uv_box("AlexLegL_Mesh", (0.22, 0.23, 0.70), (0.0, 0.0, -0.35), mat_alex, col_alex, alex_uv_leg, parent=alex_leg_l)

alex_leg_r = bpy.data.objects.new("AlexLegR", None)
alex_leg_r.location = (0.115, 0.0, 0.70)
link_only(alex_leg_r, col_alex)
add_uv_box("AlexLegR_Mesh", (0.22, 0.23, 0.70), (0.0, 0.0, -0.35), mat_alex, col_alex, alex_uv_leg, parent=alex_leg_r)

export_collection("Col_DirectorAlex", "director_alex.glb", apply_modifiers=False)
exclude("Col_DirectorAlex")


# ==============================================================================
# 4. BUILD MINECRAFT CREEPER (Col_Creeper) -> creeper.glb (facing -Y_bl)
# ==============================================================================
img_creeper = bpy.data.images.get("CreeperTex") or bpy.data.images.new("CreeperTex", width=64, height=64)
px_cr = [0.0] * (64 * 64 * 4)

rng = random.Random(42)
CREEPER_GREENS = [
    (0.30, 0.76, 0.25, 1.0),
    (0.24, 0.64, 0.20, 1.0),
    (0.40, 0.85, 0.35, 1.0),
    (0.18, 0.48, 0.15, 1.0),
    (0.54, 0.88, 0.48, 1.0),
]

# Paint 8x8 pixel cells across the 64x64 texture (each Minecraft pixel = 4x4 texels -> 16x16 regions)
for gy in range(16):
    for gx in range(16):
        c = rng.choice(CREEPER_GREENS)
        fill_rect(px_cr, 64, 64, gx * 4, gy * 4, (gx + 1) * 4, (gy + 1) * 4, c)

# Paint iconic 8x8 Creeper face in region (0,0)-(32,32) (4 texels per MC pixel)
CR_BLACK = (0.04, 0.05, 0.04, 1.0)
# Eyes: (1,2)-(3,4) and (5,2)-(7,4) in 8x8 MC grid
fill_rect(px_cr, 64, 64, 4, 8, 12, 16, CR_BLACK)
fill_rect(px_cr, 64, 64, 20, 8, 28, 16, CR_BLACK)
# Nose bridge: (3,4)-(5,5)
fill_rect(px_cr, 64, 64, 12, 16, 20, 20, CR_BLACK)
# Mouth center: (2,5)-(6,7)
fill_rect(px_cr, 64, 64, 8, 20, 24, 28, CR_BLACK)
# Mouth fangs: (2,7)-(3,8) and (5,7)-(6,8)
fill_rect(px_cr, 64, 64, 8, 28, 12, 32, CR_BLACK)
fill_rect(px_cr, 64, 64, 20, 28, 24, 32, CR_BLACK)

img_creeper.pixels = px_cr
img_creeper.pack()
mat_creeper = make_pixel_tex_mat("Mat_CreeperPixel", img_creeper)

col_cr = ensure_collection("Col_Creeper")

cr_uv_head = {
    "front": (0, 0, 32, 32),
    "default": (32, 0, 64, 32),
}
cr_uv_body = {
    "default": (0, 32, 32, 64),
}

# Creeper proportions (height ~1.64m): legs 0.36m, torso 0.74m (Z=0.36..1.10), head 0.48m (Z=1.10..1.58)
cr_head = bpy.data.objects.new("CreeperHead", None)
cr_head.location = (0.0, 0.0, 1.10)
link_only(cr_head, col_cr)
add_uv_box("CreeperHead_Mesh", (0.48, 0.48, 0.48), (0.0, 0.0, 0.24), mat_creeper, col_cr, cr_uv_head, parent=cr_head)

add_uv_box("CreeperBody", (0.46, 0.24, 0.74), (0.0, 0.0, 0.73), mat_creeper, col_cr, cr_uv_body)

# 4 feet articulated at Z=0.36
leg_specs = [
    ("CreeperLegFL", (-0.115, -0.22, 0.36)),
    ("CreeperLegFR", (0.115, -0.22, 0.36)),
    ("CreeperLegBL", (-0.115, 0.22, 0.36)),
    ("CreeperLegBR", (0.115, 0.22, 0.36)),
]
for leg_name, leg_loc in leg_specs:
    piv = bpy.data.objects.new(leg_name, None)
    piv.location = leg_loc
    link_only(piv, col_cr)
    add_uv_box(f"{leg_name}_Mesh", (0.22, 0.22, 0.36), (0.0, 0.0, -0.18), mat_creeper, col_cr, cr_uv_body, parent=piv)

export_collection("Col_Creeper", "creeper.glb", apply_modifiers=False)
exclude("Col_Creeper")

bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
print("All v2 Blender assets exported and saved cleanly!")
