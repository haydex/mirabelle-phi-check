"""Makes what the home page's tile pictures are drawn from.

Run it with Blender (written for 5.2), not with Python itself:

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \\
        -P render.py

It reads the home figure's own model (src/assets/home-skeleton.glb: a body
surface and a skeleton with no head) and writes four things:

    src/assets/home-scan-front.webp     the figure from the front, as an X-ray
    src/assets/home-scan-slice.webp     a slice through its chest, as a CT
    src/assets/home-scan-volume.webp    its chest as a block, as an X-ray
    src/features/home-workflows/scanGeometry.js
                                        where those pictures sit in the model,
                                        and the lines drawn round the block

The pictures are worked out the way a scanner makes them: every ray through
the model adds up how much body and how much bone it passed, and more of
either is brighter. Nothing is lit. src/features/home-workflows/WorkflowArt.jsx
places the pictures in panes and draws the lines, boxes and marks on top.

No exam is read anywhere. What the model does not have is made up, and plain:
the head is an egg with no face, and the slice's lungs and heart are simple
shapes fitted inside its ribs.

Set HOME_ART_PASSES to a folder to keep the measured passes between runs,
which makes changing only the look (the numbers under "the look") quick.
"""

import json
import math
import os
import tempfile
import warnings
from collections.abc import Callable
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

PROJECT = Path(__file__).resolve().parents[2]
MODEL = PROJECT / "src" / "assets" / "home-skeleton.glb"
ASSETS = PROJECT / "src" / "assets"
GEOMETRY_FILE = PROJECT / "src" / "features" / "home-workflows" / "scanGeometry.js"
KEPT_PASSES = os.environ.get("HOME_ART_PASSES")
SCRATCH = tempfile.TemporaryDirectory(prefix="home-art-")
PASSES = Path(KEPT_PASSES or SCRATCH.name)

# ---------------------------------------------------------------- the model

# Heights in the model, which stands 1.8 tall with its neck at the top.
SLICE_LEVEL = 1.47
SLICE_DEPTH = 0.026
VOLUME_LOW = 1.265
VOLUME_HIGH = 1.72
# How fine the body's rebuilt skin is.
BODY_GRAIN = 0.0025

# The plain head: an egg, squarer below so that it covers the neck's cut top,
# and narrower below the cheeks so that it reads as a head on a neck.
HEAD_MIDDLE = (0.0, -0.022, 1.905)
HEAD_HALF_WIDTH = 0.084
HEAD_HALF_DEPTH = 0.104
HEAD_ABOVE = 0.11
HEAD_BELOW = 0.185
HEAD_SQUARENESS = 5.0
HEAD_CHEEK = 1.875
HEAD_JAW = 1.80
HEAD_NECK_WIDTH = 0.87

# What the model's skin has between the legs is smoothed out of the front view.
GROIN = {"half_width": 0.045, "low": 0.882, "high": 1.012}

# ------------------------------------------------------------- the pictures

# Pixels to one of the model's units, and what each picture shows of it.
FRONT_DENSITY = 900
FRONT = {"width": 0.84, "height": 2.10, "top": 2.07}
SLICE_DENSITY = 1100
SLICE = {"width": 0.42, "height": 0.34, "middle": (0.0, -0.017)}
# The model's arms hang against its chest. The slice leaves them out, as if
# they were raised: its sides end on a shallow curve this far from the middle.
SLICE_HALF_WIDTH = 0.19
SLICE_SIDE_MIDDLE = 0.02
SLICE_SIDE_REACH = 0.2
VOLUME_SIZE = (960, 800)
VOLUME_TURN = math.radians(-34)
VOLUME_TILT = math.radians(20)
# The block's box stands this far off its sides, and the picture this much
# wider than the box.
VOLUME_MARGIN = 0.035
VOLUME_PADDING = 1.03
# Outlines smaller than this many square pixels are left out.
SMALLEST_OUTLINE = 40

# ----------------------------------------------------------------- the look

# How strongly each thing a ray passes dims it: per unit of body or bone it
# goes through, and per surface of skin or bone it crosses.
SOFT_DENSITY = 0.95
SKIN_DENSITY = 0.016
BONE_DENSITY = 12.0
CORTEX_DENSITY = 0.09
# How much fainter the edges at the far side of a shape are drawn than those
# at the near side. A real X-ray weighs both the same, which makes the ribs
# at the back as busy as the ribs at the front.
FAR_EDGES_FADE = 0.55

# The X-ray's colours: one for the body, and from thin to dense bone.
TISSUE = (43, 183, 196)
BONE_RAMP = (
    (0.0, (58, 188, 199)),
    (0.35, (112, 222, 230)),
    (0.7, (190, 246, 249)),
    (1.0, (243, 255, 255)),
)
# How soon bone hides what is behind it.
BONE_COVER = 1.5

# The slice's greys, from 0 (air) to 1 (the densest bone), and their colours.
CT_LUNG = 0.05
CT_FAT = 0.27
CT_MUSCLE = 0.42
CT_HEART = 0.47
CT_SKIN = 0.52
CT_BONE = 0.66
CT_RAMP = (
    (0.0, (8, 24, 30)),
    (0.3, (22, 78, 88)),
    (0.45, (33, 112, 124)),
    (0.7, (120, 222, 230)),
    (1.0, (243, 255, 255)),
)
# The chest's inside, in the model's units: how far the lungs keep from the
# ribs and from the skin, and the heart and vessels between them. `aside` is
# towards the figure's left; `along` is a share of the way from breastbone to
# spine, as is the heart's `half_depth`.
LUNG_INSET = 0.006
LUNG_WALL = 0.02
HEART = {"aside": 0.02, "along": 0.36, "half_width": 0.062, "half_depth": 0.38}
VESSELS = {
    "aside": 0.014,
    "before_spine": 0.018,
    "half_width": 0.03,
    "half_depth": 0.028,
}
MIDDLE_BAND = {"aside": 0.01, "half_width": 0.016}
HEART_ROUNDING = 0.008

Point = tuple[float, float, float]
Loop = list[tuple[float, float]]
Colour = tuple[int, int, int]
Object = bpy.types.Object
Material = bpy.types.Material
Scene = bpy.types.Scene
Socket = bpy.types.NodeSocket
Array = np.ndarray

# ------------------------------------------------------------------ numbers


def blurred(values: Array, sigma: float) -> Array:
    """A Gaussian blur, one direction at a time."""
    reach = max(1, round(sigma * 3))
    offsets = np.arange(-reach, reach + 1)
    weights = np.exp(-(offsets**2) / (2 * sigma**2))
    weights /= weights.sum()
    out = values.astype(np.float32)
    for axis in (0, 1):
        pad = [(reach, reach) if a == axis else (0, 0) for a in (0, 1)]
        padded = np.pad(out, pad, mode="edge")
        length = out.shape[axis]
        out = sum(
            weight * np.take(padded, range(start, start + length), axis=axis)
            for start, weight in enumerate(weights)
        )
    return out


def smooth_step(values: Array, low: float, high: float) -> Array:
    part = np.clip((values - low) / (high - low), 0.0, 1.0)
    return part * part * (3 - 2 * part)


def rounded(mask: Array, sigma: float) -> Array:
    """A mask with its corners rounded and a soft edge."""
    return smooth_step(blurred(mask, sigma), 0.42, 0.58)


def ramp(values: Array, stops: tuple[tuple[float, Colour], ...]) -> Array:
    """A colour for every value, between the stops' colours."""
    places = [place for place, _ in stops]
    channels = [
        np.interp(values, places, [colour[channel] / 255 for _, colour in stops])
        for channel in range(3)
    ]
    return np.stack(channels, axis=-1)


def without_specks(values: Array, tolerance: float) -> Array:
    """Replaces lone wrong points with the middle value of their neighbours."""
    padded = np.pad(values, 1, mode="edge")
    height, width = values.shape
    around = [
        padded[row : row + height, column : column + width]
        for row in range(3)
        for column in range(3)
    ]
    middle = np.median(around, axis=0)
    return np.where(np.abs(values - middle) > tolerance, middle, values)


def middle_of_neighbours(values: Array, rows: Array, columns: Array) -> Array:
    """For each of the points given, the middle value of the points within
    three of it that have one (NaN marks those that have none)."""
    reach = 3
    padded = np.pad(values, reach, mode="edge")
    side = range(2 * reach + 1)
    around = np.stack(
        [padded[rows + row, columns + column] for row in side for column in side]
    )
    with warnings.catch_warnings():
        # A point with no usable neighbour at all becomes zero.
        warnings.simplefilter("ignore", category=RuntimeWarning)
        return np.nan_to_num(np.nanmedian(around, axis=0))


def repaired(lengths: Array, most: float) -> Array:
    """Measured lengths with the impossible ones replaced from round them.
    A ray that slips through a gap in the model comes back far too long or
    negative; so do the rays beside it, a little."""
    wrong = (lengths > most) | (lengths < -most / 40)
    padded = np.pad(wrong, 1)
    height, width = wrong.shape
    beside = [
        padded[row : row + height, column : column + width]
        for row in range(3)
        for column in range(3)
    ]
    rows, columns = np.nonzero(np.any(beside, axis=0))
    usable = np.clip(lengths, 0.0, most)
    usable[rows, columns] = np.nan
    usable[rows, columns] = middle_of_neighbours(usable, rows, columns)
    return usable


def filled_in(values: Array, hole: Array, sigma: float) -> Array:
    """`values` with the `hole` (0 to 1) filled smoothly from round it."""
    keep = 1 - hole
    spread = blurred(values * keep, sigma) / np.maximum(blurred(keep, sigma), 1e-4)
    return values * keep + spread * hole


# ------------------------------------------------------------------- meshes


def boundary_edges(build: bmesh.types.BMesh) -> list:
    return [edge for edge in build.edges if len(edge.link_faces) == 1]


def everything(build: bmesh.types.BMesh) -> list:
    return build.verts[:] + build.edges[:] + build.faces[:]


def connected_pieces(build: bmesh.types.BMesh) -> list[list]:
    """A mesh's separate pieces as lists of points, largest first."""
    seen: set[int] = set()
    pieces = []
    for start in build.verts:
        if start.index in seen:
            continue
        seen.add(start.index)
        waiting = [start]
        piece = []
        while waiting:
            current = waiting.pop()
            piece.append(current)
            for edge in current.link_edges:
                other = edge.other_vert(current)
                if other.index not in seen:
                    seen.add(other.index)
                    waiting.append(other)
        pieces.append(piece)
    return sorted(pieces, key=len, reverse=True)


def keep_inner_skin(body: Object) -> None:
    """The model's skin is two layers a hair apart, plus crumbs. Keeps the
    inner layer, which is the more nearly closed of the two."""
    build = bmesh.new()
    build.from_mesh(body.data)
    inner = {vert.index for vert in connected_pieces(build)[1]}
    others = [vert for vert in build.verts if vert.index not in inner]
    bmesh.ops.delete(build, geom=others, context="VERTS")
    bmesh.ops.holes_fill(build, edges=boundary_edges(build), sides=0)
    build.to_mesh(body.data)
    build.free()


def close_and_face_outward(obj: Object) -> None:
    """Fills holes and turns every face outward, so that a ray can tell going
    into a shape from coming out of it."""
    build = bmesh.new()
    build.from_mesh(obj.data)
    bmesh.ops.holes_fill(build, edges=boundary_edges(build), sides=0)
    bmesh.ops.recalc_face_normals(build, faces=build.faces[:])
    build.to_mesh(obj.data)
    build.free()


def add_object(name: str, mesh: bpy.types.Mesh) -> Object:
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def head_width_at(height: float) -> float:
    """How wide the head is at a height, as a share of its widest: it narrows
    from the cheeks down to the jaw, to the width of a neck."""
    part = min(max((HEAD_CHEEK - height) / (HEAD_CHEEK - HEAD_JAW), 0.0), 1.0)
    return 1 - (1 - HEAD_NECK_WIDTH) * part * part * (3 - 2 * part)


def head_mesh() -> bpy.types.Mesh:
    """A plain head with no face: an egg, squarer towards the jaw."""
    middle = Vector(HEAD_MIDDLE)
    build = bmesh.new()
    bmesh.ops.create_uvsphere(build, u_segments=72, v_segments=64, radius=1.0)
    for vert in build.verts:
        x, y, z = vert.co
        spread, rise = 1.0, z * HEAD_ABOVE
        if z < 0:
            around = math.hypot(x, y)
            spread = around ** (2 / HEAD_SQUARENESS - 1) if around > 1e-9 else 0.0
            rise = -((-z) ** (2 / HEAD_SQUARENESS)) * HEAD_BELOW
        across = x * spread * HEAD_HALF_WIDTH * head_width_at(middle.z + rise)
        vert.co = middle + Vector((across, y * spread * HEAD_HALF_DEPTH, rise))
    mesh = bpy.data.meshes.new("head")
    build.to_mesh(mesh)
    build.free()
    return mesh


def as_one_skin(name: str, meshes: list[bpy.types.Mesh]) -> Object:
    """Shapes that overlap, rebuilt as one closed, even skin round them all."""
    build = bmesh.new()
    for mesh in meshes:
        build.from_mesh(mesh)
    joined = bpy.data.meshes.new(f"{name}-parts")
    build.to_mesh(joined)
    build.free()
    rough = add_object(f"{name}-rough", joined)
    remesh = rough.modifiers.new("remesh", "REMESH")
    remesh.mode = "VOXEL"
    remesh.voxel_size = BODY_GRAIN
    remesh.adaptivity = 0.0
    remesh.use_smooth_shade = True
    settled = rough.evaluated_get(bpy.context.evaluated_depsgraph_get())
    skin = add_object(name, bpy.data.meshes.new_from_object(settled))
    bpy.data.objects.remove(rough)
    return skin


def copy_between(source: Object, name: str, low: float, high: float) -> Object:
    """A copy of a shape with what is below `low` and above `high` cut away
    and the cut ends closed with flat faces of their own."""
    build = bmesh.new()
    build.from_mesh(source.data)
    for level, away in ((low, -1), (high, 1)):
        cut = bmesh.ops.bisect_plane(
            build,
            geom=everything(build),
            plane_co=(0, 0, level),
            plane_no=(0, 0, away),
            clear_outer=True,
        )
        rim = [g for g in cut["geom_cut"] if isinstance(g, bmesh.types.BMEdge)]
        filled = bmesh.ops.holes_fill(build, edges=rim, sides=0)
        for face in filled["faces"]:
            face.smooth = False
        bmesh.ops.split_edges(build, edges=rim)
    mesh = bpy.data.meshes.new(name)
    build.to_mesh(mesh)
    build.free()
    return add_object(name, mesh)


def keep_middle_pieces(obj: Object, half_width: float) -> None:
    """Drops the pieces of a shape that lie wholly to one side: the arms."""
    build = bmesh.new()
    build.from_mesh(obj.data)
    aside = [
        vert
        for piece in connected_pieces(build)
        if min(abs(vert.co.x) for vert in piece) > half_width
        for vert in piece
    ]
    bmesh.ops.delete(build, geom=aside, context="VERTS")
    build.to_mesh(obj.data)
    build.free()


def bounds_of(obj: Object, margin: float) -> tuple[Vector, Vector]:
    """A shape's box, `margin` wider on its sides but not above or below."""
    points = [vert.co for vert in obj.data.vertices]
    low = Vector([min(point[axis] for point in points) for axis in range(3)])
    high = Vector([max(point[axis] for point in points) for axis in range(3)])
    spread = Vector((margin, margin, 0))
    return low - spread, high + spread


# ------------------------------------------------------------------- scenes


def new_scene() -> Scene:
    """An empty scene that measures light exactly and writes it as numbers."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 48
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 0
    scene.cycles.transparent_max_bounces = 1024
    scene.cycles.sample_clamp_direct = 0
    scene.cycles.sample_clamp_indirect = 0
    scene.render.film_transparent = False
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "32"
    scene.render.image_settings.color_mode = "RGB"
    scene.world = bpy.data.worlds.new("world")
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.0
    return scene


def load_model() -> tuple[Object, Object]:
    """The model's body (the one layer of its skin kept) and its skeleton."""
    bpy.ops.import_scene.gltf(filepath=str(MODEL))
    body = bpy.data.objects["body"]
    skeleton = bpy.data.objects["skeleton"]
    for obj in (body, skeleton):
        obj.data.transform(obj.matrix_world)
        obj.matrix_world = Matrix.Identity(4)
    keep_inner_skin(body)
    close_and_face_outward(skeleton)
    return body, skeleton


class View:
    """Where a camera with no perspective looks at the model from, and where
    it puts a point of the model in the picture."""

    def __init__(
        self, target: Point, toward_eye: Point, up: Point, size: tuple[int, int]
    ) -> None:
        self.size = size
        self.target = Vector(target)
        self.forward = -Vector(toward_eye).normalized()
        self.right = self.forward.cross(Vector(up)).normalized()
        self.up = self.right.cross(self.forward)
        self.span = 1.0

    def showing(self, span: float) -> "View":
        """Sets how much of the model the picture's longer side shows."""
        self.span = span
        return self

    def holding(self, points: list[Vector], padding: float) -> "View":
        """Sets how much the picture shows so that `points` all fit in it."""
        width, height = self.size
        across = max(abs((point - self.target).dot(self.right)) for point in points)
        upward = max(abs((point - self.target).dot(self.up)) for point in points)
        longer = max(self.size)
        return self.showing(
            2 * padding * max(across * longer / width, upward * longer / height)
        )

    def aim(self, scene: Scene) -> None:
        """Makes this the view the scene is rendered from."""
        data = bpy.data.cameras.new("camera")
        data.type = "ORTHO"
        data.ortho_scale = self.span
        camera = bpy.data.objects.new("camera", data)
        scene.collection.objects.link(camera)
        turn = Matrix((self.right, self.up, -self.forward)).transposed()
        eye = self.target - self.forward * 6
        camera.matrix_world = Matrix.Translation(eye) @ turn.to_4x4()
        scene.camera = camera
        scene.render.resolution_x, scene.render.resolution_y = self.size

    @property
    def per_unit(self) -> float:
        """Pixels to one of the model's units."""
        return max(self.size) / self.span

    def place(self, point: Point) -> tuple[float, float]:
        """Where a point of the model lands, in the picture's own pixels."""
        offset = Vector(point) - self.target
        return (
            self.size[0] / 2 + offset.dot(self.right) * self.per_unit,
            self.size[1] / 2 - offset.dot(self.up) * self.per_unit,
        )

    def depth(self, point: Point) -> float:
        """How far behind the view's target a point of the model is."""
        return (Vector(point) - self.target).dot(self.forward)


# ---------------------------------------------------------------- materials


def value_node(tree: bpy.types.NodeTree, operation: str, *inputs: object) -> Socket:
    """A maths node; each input is a number or another node's output."""
    node = tree.nodes.new("ShaderNodeMath")
    node.operation = operation
    for socket, value in zip(node.inputs, inputs):
        if isinstance(value, (int, float)):
            socket.default_value = value
        else:
            tree.links.new(value, socket)
    return node.outputs[0]


def distance_along(tree: bpy.types.NodeTree, view: View) -> Socket:
    """How far along the view each point of a surface is, from the view's
    target: negative in front of it."""
    geometry = tree.nodes.new("ShaderNodeNewGeometry")
    along = tree.nodes.new("ShaderNodeVectorMath")
    along.operation = "DOT_PRODUCT"
    along.inputs[1].default_value = view.forward
    tree.links.new(geometry.outputs["Position"], along.inputs[0])
    return value_node(
        tree, "SUBTRACT", along.outputs["Value"], view.target.dot(view.forward)
    )


def added_light(
    name: str, light_of: Callable[[bpy.types.NodeTree], Socket]
) -> Material:
    """A material that only adds light to whatever is behind it. `light_of`
    is given the material's nodes and returns how much light, or what
    colour."""
    mat = bpy.data.materials.new(name)
    tree = mat.node_tree
    tree.nodes.clear()
    light = light_of(tree)
    emission = tree.nodes.new("ShaderNodeEmission")
    kind = "Color" if light.type == "RGBA" else "Strength"
    tree.links.new(light, emission.inputs[kind])
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    clear = tree.nodes.new("ShaderNodeBsdfTransparent")
    both = tree.nodes.new("ShaderNodeAddShader")
    tree.links.new(clear.outputs[0], both.inputs[0])
    tree.links.new(emission.outputs[0], both.inputs[1])
    tree.links.new(both.outputs[0], out.inputs["Surface"])
    return mat


def depth_material(view: View) -> Material:
    """Measures how much of a closed shape each ray passes through: it adds a
    surface's distance along the ray to red where the ray leaves the shape
    and to green where it enters, so red minus green is the length inside."""

    def lengths(tree: bpy.types.NodeTree) -> Socket:
        geometry = tree.nodes.new("ShaderNodeNewGeometry")
        # Kept above zero: light cannot be negative.
        distance = value_node(tree, "ADD", distance_along(tree, view), 2.0)
        leaving = value_node(tree, "MULTIPLY", distance, geometry.outputs["Backfacing"])
        colour = tree.nodes.new("ShaderNodeCombineColor")
        tree.links.new(leaving, colour.inputs[0])
        tree.links.new(
            value_node(tree, "SUBTRACT", distance, leaving), colour.inputs[1]
        )
        return colour.outputs[0]

    return added_light("depth", lengths)


def shell_material(view: View, near: float, far: float) -> Material:
    """Measures the surfaces each ray crosses, as a thin shell would dim it:
    one for a surface met square on, more for one that is grazed. This is
    what draws edges, as the dense outside of a bone does on an X-ray.
    Surfaces count for less from `near` to `far` along the view."""

    def crossings(tree: bpy.types.NodeTree) -> Socket:
        weight = tree.nodes.new("ShaderNodeLayerWeight")
        weight.inputs["Blend"].default_value = 0.5
        square_on = value_node(tree, "SUBTRACT", 1.0, weight.outputs["Facing"])
        path = value_node(
            tree, "DIVIDE", 1.0, value_node(tree, "MAXIMUM", square_on, 0.08)
        )
        fade = tree.nodes.new("ShaderNodeMapRange")
        fade.inputs["From Min"].default_value = near
        fade.inputs["From Max"].default_value = far
        fade.inputs["To Min"].default_value = 1.0
        fade.inputs["To Max"].default_value = 1.0 - FAR_EDGES_FADE
        tree.links.new(distance_along(tree, view), fade.inputs["Value"])
        return value_node(tree, "MULTIPLY", path, fade.outputs["Result"])

    return added_light("shell", crossings)


# ------------------------------------------------------------------- passes


def read_pass(path: Path) -> Array:
    image = bpy.data.images.load(str(path))
    image.colorspace_settings.name = "Non-Color"
    width, height = image.size
    flat = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(flat)
    bpy.data.images.remove(image)
    return flat.reshape(height, width, 4)[::-1].copy()


def measure(scene: Scene, name: str, shapes: list[Object], mat: Material) -> Array:
    """Renders only `shapes`, in one measuring material, and reads it back."""
    path = PASSES / f"{name}.exr"
    if KEPT_PASSES and path.exists():
        return read_pass(path)
    for obj in scene.objects:
        if obj.type == "MESH":
            obj.hide_render = obj not in shapes
    for obj in shapes:
        obj.data.materials.clear()
        obj.data.materials.append(mat)
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    return read_pass(path)


def depth_range(view: View, shapes: list[Object]) -> tuple[float, float]:
    """How far along the view the nearest and the farthest of `shapes` are."""
    depths = [view.depth(vert.co) for shape in shapes for vert in shape.data.vertices]
    return min(depths), max(depths)


def thickness(scene: Scene, view: View, name: str, shapes: list[Object]) -> Array:
    """How much of `shapes` each ray passes through, in the model's units."""
    pixels = measure(scene, f"{name}-depth", shapes, depth_material(view))
    near, far = depth_range(view, shapes)
    # No ray can pass through more of the shapes than they are deep.
    most = 1.02 * (far - near)
    return without_specks(repaired(pixels[..., 0] - pixels[..., 1], most), most / 20)


def shell(scene: Scene, view: View, name: str, shapes: list[Object]) -> Array:
    """The surfaces of `shapes` each ray crosses, grazed ones counting more
    and far ones less."""
    mat = shell_material(view, *depth_range(view, shapes))
    return measure(scene, f"{name}-shell", shapes, mat)[..., 0]


# ----------------------------------------------------------------- pictures


def save_picture(pixels: Array, path: Path, quality: int = 90) -> None:
    """Writes colours with see-through (rows from the top) as a WebP."""
    height, width = pixels.shape[:2]
    image = bpy.data.images.new(path.stem, width, height, alpha=True)
    image.alpha_mode = "STRAIGHT"
    image.pixels.foreach_set(np.clip(pixels[::-1], 0, 1).astype(np.float32).ravel())
    image.file_format = "WEBP"
    image.save(filepath=str(path), quality=quality)
    bpy.data.images.remove(image)
    print(f"home-workflow-art: wrote {path}")


def x_ray(soft: Array, skin: Array, bone: Array, cortex: Array) -> Array:
    """An X-ray picture from what each ray passed: a faint body with a fine
    edge, and brighter bone. Colours with their own see-through."""
    tissue = 1 - np.exp(-(SOFT_DENSITY * soft + SKIN_DENSITY * skin))
    skeleton = 1 - np.exp(-(BONE_DENSITY * bone + CORTEX_DENSITY * cortex))
    bone_cover = np.clip(skeleton * BONE_COVER, 0.0, 1.0) ** 0.9
    tissue_cover = tissue * (1 - bone_cover)
    cover = bone_cover + tissue_cover
    colour = (
        ramp(skeleton, BONE_RAMP) * bone_cover[..., None]
        + np.array(TISSUE, dtype=np.float32) / 255 * tissue_cover[..., None]
    ) / np.maximum(cover, 1e-6)[..., None]
    return np.concatenate([colour, cover[..., None]], axis=-1)


def measured_x_ray(
    scene: Scene,
    view: View,
    name: str,
    body: Object,
    bones: Object,
    hole: Array | None = None,
) -> Array:
    """An X-ray picture of a body and the bones in it. A `hole` in the body
    (0 to 1) is filled smoothly from round it."""
    soft = thickness(scene, view, f"{name}-body", [body])
    skin = shell(scene, view, f"{name}-body", [body])
    if hole is not None:
        soft, skin = filled_in(soft, hole, 14.0), filled_in(skin, hole, 14.0)
    bone = thickness(scene, view, f"{name}-bone", [bones])
    cortex = shell(scene, view, f"{name}-bone", [bones])
    return x_ray(soft, skin, bone, cortex)


def groin_hole(view: View) -> Array:
    """Where the front view shows what is between the legs, soft-edged."""
    width, height = view.size
    left, top = view.place((-GROIN["half_width"], 0, GROIN["high"]))
    right, bottom = view.place((GROIN["half_width"], 0, GROIN["low"]))
    hole = np.zeros((height, width), dtype=np.float32)
    hole[round(top) : round(bottom), round(left) : round(right)] = 1.0
    return np.clip(blurred(hole, 5.0) * 1.6 - 0.3, 0.0, 1.0)


def front() -> dict:
    """The whole figure from the front, with its plain head."""
    scene = new_scene()
    body, skeleton = load_model()
    figure = as_one_skin("figure", [body.data, head_mesh()])
    size = (
        round(FRONT["width"] * FRONT_DENSITY),
        round(FRONT["height"] * FRONT_DENSITY),
    )
    middle = (0, 0, FRONT["top"] - FRONT["height"] / 2)
    view = View(middle, (0, -1, 0), (0, 0, 1), size).showing(FRONT["height"])
    view.aim(scene)
    picture = measured_x_ray(scene, view, "front", figure, skeleton, groin_hole(view))
    save_picture(picture, ASSETS / "home-scan-front.webp")
    return dict(FRONT)


# ------------------------------------------------------------ the block


def walk_loops(neighbours: dict[int, list[int]]) -> list[list[int]]:
    """Follows joined points round into loops of three or more."""
    seen: set[int] = set()
    loops = []
    for start in neighbours:
        if start in seen:
            continue
        loop = [start]
        seen.add(start)
        previous, current = None, start
        while True:
            onward = [n for n in neighbours[current] if n != previous and n not in seen]
            if not onward:
                break
            previous, current = current, onward[0]
            loop.append(current)
            seen.add(current)
        if len(loop) >= 3:
            loops.append(loop)
    return loops


def outlines_at(obj: Object, level: float) -> list[list[Vector]]:
    """The closed outlines where a level plane cuts a shape."""
    build = bmesh.new()
    build.from_mesh(obj.data)
    bmesh.ops.bisect_plane(
        build,
        geom=everything(build),
        plane_co=(0, 0, level),
        plane_no=(0, 0, 1),
        clear_outer=True,
        clear_inner=True,
    )
    neighbours: dict[int, list[int]] = {}
    for edge in build.edges:
        first, second = (vert.index for vert in edge.verts)
        neighbours.setdefault(first, []).append(second)
        neighbours.setdefault(second, []).append(first)
    places = {vert.index: vert.co.copy() for vert in build.verts}
    build.free()
    return [[places[i] for i in loop] for loop in walk_loops(neighbours)]


def area(loop: Loop) -> float:
    total = 0.0
    for index, (x, y) in enumerate(loop):
        next_x, next_y = loop[(index + 1) % len(loop)]
        total += x * next_y - next_x * y
    return abs(total) / 2


def thinned(points: Loop, tolerance: float) -> Loop:
    """A chain with the points left out that sit within `tolerance` of the
    line between their neighbours (Douglas and Peucker's method)."""
    if len(points) < 3:
        return points
    (x0, y0), (x1, y1) = points[0], points[-1]
    across, down = x1 - x0, y1 - y0
    length = math.hypot(across, down) or 1e-12
    offsets = [
        abs(down * (x - x0) - across * (y - y0)) / length for x, y in points[1:-1]
    ]
    furthest = max(range(len(offsets)), key=offsets.__getitem__)
    if offsets[furthest] <= tolerance:
        return [points[0], points[-1]]
    split = furthest + 1
    return thinned(points[: split + 1], tolerance)[:-1] + thinned(
        points[split:], tolerance
    )


def path_of(points: Loop, closed: bool = True) -> str:
    steps = "L".join(f"{round(x, 1):g} {round(y, 1):g}" for x, y in points)
    return f"M{steps}{'z' if closed else ''}"


def outline_path(view: View, loops: list[list[Vector]]) -> str:
    """Outlines in the model as one SVG path in a view's pixels."""
    parts = []
    for loop in loops:
        flat = [view.place(point) for point in loop]
        if area(flat) < SMALLEST_OUTLINE:
            continue
        half = len(flat) // 2
        parts.append(
            path_of(
                thinned(flat[: half + 1], 0.35)[:-1]
                + thinned(flat[half:] + [flat[0]], 0.35)[:-1]
            )
        )
    return "".join(parts)


def box_edges(low: Vector, high: Vector) -> list[tuple[Vector, Vector]]:
    """A box's twelve edges, each as its two corners."""
    corners = [
        Vector((x, y, z))
        for x in (low.x, high.x)
        for y in (low.y, high.y)
        for z in (low.z, high.z)
    ]
    return [
        (a, b)
        for index, a in enumerate(corners)
        for b in corners[index + 1 :]
        if sum(a[axis] != b[axis] for axis in range(3)) == 1
    ]


def box_paths(view: View, low: Vector, high: Vector) -> dict:
    """The box's edges as SVG paths: the three that meet at its far corner,
    which the block is in front of, and the nine that are in front of it.
    With them, where its other seven corners are."""
    edges = box_edges(low, high)
    corners = {corner.to_tuple() for edge in edges for corner in edge}
    far = max(corners, key=view.depth)
    paths = {"back": "", "front": ""}
    for a, b in edges:
        side = "back" if far in (a.to_tuple(), b.to_tuple()) else "front"
        paths[side] += path_of([view.place(a), view.place(b)], closed=False)
    near = [view.place(corner) for corner in sorted(corners - {far})]
    return {**paths, "corners": [[round(x, 1), round(y, 1)] for x, y in near]}


def block_lines(view: View, block: Object, low: Vector, high: Vector) -> dict:
    """The lines drawn round the block: its box, the level plane the chest
    slice is taken on, and the block's outline there and at its two ends."""
    plane = [
        (low.x, low.y, SLICE_LEVEL),
        (high.x, low.y, SLICE_LEVEL),
        (high.x, high.y, SLICE_LEVEL),
        (low.x, high.y, SLICE_LEVEL),
    ]
    ends = outlines_at(block, low.z + 1e-4) + outlines_at(block, high.z - 1e-4)
    return {
        "box": box_paths(view, low, high),
        "plane": path_of([view.place(corner) for corner in plane]),
        "outline": outline_path(view, outlines_at(block, SLICE_LEVEL)),
        "ends": outline_path(view, ends),
    }


def volume() -> dict:
    """The chest as a block, seen from above and to one side."""
    scene = new_scene()
    body, skeleton = load_model()
    figure = as_one_skin("figure", [body.data])
    block = copy_between(figure, "block", VOLUME_LOW, VOLUME_HIGH)
    bones = copy_between(skeleton, "block-bones", VOLUME_LOW, VOLUME_HIGH)
    low, high = bounds_of(block, VOLUME_MARGIN)
    toward_eye = (
        math.sin(VOLUME_TURN) * math.cos(VOLUME_TILT),
        -math.cos(VOLUME_TURN) * math.cos(VOLUME_TILT),
        math.sin(VOLUME_TILT),
    )
    corners = [corner for edge in box_edges(low, high) for corner in edge]
    view = View((low + high) / 2, toward_eye, (0, 0, 1), VOLUME_SIZE)
    view.holding(corners, VOLUME_PADDING).aim(scene)
    picture = measured_x_ray(scene, view, "volume", block, bones)
    save_picture(picture, ASSETS / "home-scan-volume.webp")
    return {"size": list(VOLUME_SIZE), **block_lines(view, block, low, high)}


# ------------------------------------------------------------ the slice


class SliceGrid:
    """The slice picture's points, in the model's units: `across` grows to
    the figure's left (the picture's right) and `back` towards its back
    (the picture's bottom)."""

    def __init__(self, view: View) -> None:
        width, height = view.size
        self.per_unit = view.per_unit
        columns, rows = np.meshgrid(np.arange(width), np.arange(height))
        self.across = (columns + 0.5 - width / 2) / view.per_unit + view.target.x
        self.back = (rows + 0.5 - height / 2) / view.per_unit + view.target.y

    def pixels(self, length: float | Array) -> float | Array:
        return length * self.per_unit

    def ellipse(
        self, across: float, back: float, half_width: float, half_depth: float
    ) -> Array:
        """1 inside an ellipse and 0 outside it."""
        reach = ((self.across - across) / half_width) ** 2 + (
            (self.back - back) / half_depth
        ) ** 2
        return (reach < 1).astype(np.float32)


def torso_only(grid: SliceGrid, soft: Array) -> Array:
    """The slab's body without the arms: 1 inside the torso."""
    along = np.clip((grid.back - SLICE_SIDE_MIDDLE) / SLICE_SIDE_REACH, -1, 1)
    side = SLICE_HALF_WIDTH * np.sqrt(1 - along**2)
    return rounded(soft * (np.abs(grid.across) < side), grid.pixels(0.005))


def middle_gap(grid: SliceGrid, bone: Array) -> tuple[float, float]:
    """Where the breastbone ends and the spine begins on the midline: the
    front and back of the space between them."""
    strip = np.abs(grid.across[0]) < 0.01
    rows = np.flatnonzero(bone[:, strip].max(axis=1) > 0.3)
    if len(rows) < 2:
        raise ValueError("The slice has no breastbone and spine on its midline")
    widest = int(np.argmax(np.diff(rows)))
    return float(grid.back[rows[widest], 0]), float(grid.back[rows[widest + 1], 0])


def first_along(hit: Array) -> Array:
    """For each row, how far along the first hit is, or NaN if there is none."""
    first = hit.argmax(axis=1).astype(np.float32)
    first[~hit.any(axis=1)] = np.nan
    return first


def without_gaps(values: Array) -> Array:
    """Values round a circle, with the missing ones filled in between."""
    known = np.flatnonzero(~np.isnan(values))
    count = len(values)
    return np.interp(np.arange(count), known, values[known], period=count)


def smooth_round(values: Array, reach: int) -> Array:
    """Values round a circle, averaged with their neighbours."""
    spread = np.concatenate([values[-reach:], values, values[:reach]])
    window = np.hanning(2 * reach + 3)[1:-1]
    return np.convolve(spread, window / window.sum(), mode="valid")


def chest_cavity(
    grid: SliceGrid, torso: Array, bone: Array, centre: tuple[float, float]
) -> Array:
    """The space the ribs enclose: from `centre`, out to the first bone in
    every direction, or to short of the skin where no rib is in the way."""
    directions = 720
    angles = np.arange(directions) * (2 * math.pi / directions)
    steps = np.arange(1, int(grid.pixels(0.26)))
    column = grid.pixels(centre[0] - grid.across[0, 0])
    row = grid.pixels(centre[1] - grid.back[0, 0])
    columns = np.rint(column + np.outer(np.cos(angles), steps)).astype(int)
    rows = np.rint(row + np.outer(np.sin(angles), steps)).astype(int)
    height, width = torso.shape
    inside = (columns >= 0) & (columns < width) & (rows >= 0) & (rows < height)
    columns, rows = columns.clip(0, width - 1), rows.clip(0, height - 1)
    skin = first_along(~inside | (torso[rows, columns] < 0.5))
    ribs = first_along(inside & (bone[rows, columns] > 0.25))
    reach = np.minimum(
        without_gaps(ribs) - grid.pixels(LUNG_INSET), skin - grid.pixels(LUNG_WALL)
    )
    reach = smooth_round(reach, 6)
    around = np.arctan2(grid.back - centre[1], grid.across - centre[0])
    turn = np.rint(around / (2 * math.pi) * directions).astype(int) % directions
    distance = np.hypot(grid.across - centre[0], grid.back - centre[1])
    return (grid.pixels(distance) < reach[turn]).astype(np.float32)


def between_the_lungs(grid: SliceGrid, front: float, back: float) -> Array:
    """The heart, the great vessels before the spine, and what joins them."""
    depth = back - front
    heart = grid.ellipse(
        HEART["aside"],
        front + HEART["along"] * depth,
        HEART["half_width"],
        HEART["half_depth"] * depth,
    )
    vessels = grid.ellipse(
        VESSELS["aside"],
        back - VESSELS["before_spine"],
        VESSELS["half_width"],
        VESSELS["half_depth"],
    )
    band = np.abs(grid.across - MIDDLE_BAND["aside"]) < MIDDLE_BAND["half_width"]
    joined = np.maximum(np.maximum(heart, vessels), band.astype(np.float32))
    return rounded(joined, grid.pixels(HEART_ROUNDING))


def ct(grid: SliceGrid, soft: Array, bone: Array) -> Array:
    """A CT picture of the slab: fat under the skin, muscle, dark lungs round
    the heart, and bright bone. Colours with their own see-through."""
    torso = torso_only(grid, soft)
    bone = blurred(bone * torso, 0.8)
    front, back = middle_gap(grid, bone)
    middle = between_the_lungs(grid, front, back)
    cavity = chest_cavity(grid, torso, bone, (0.0, (front + back) / 2))
    fine = grid.pixels(0.004)
    lungs = rounded(cavity * (1 - middle), fine)
    heart = blurred(rounded(cavity * middle, fine), fine)
    deep = smooth_step(blurred(torso, grid.pixels(0.006)), 0.86, 0.98)
    edge = torso * (1 - smooth_step(blurred(torso, 1.6), 0.6, 0.97))
    grey = CT_FAT + (CT_MUSCLE - CT_FAT) * deep + (CT_HEART - CT_MUSCLE) * heart
    grey = grey * (1 - lungs) + CT_LUNG * lungs
    grey = np.maximum(grey, CT_SKIN * edge)
    solid = smooth_step(bone, 0.05, 0.5)
    grey = grey * (1 - solid) + (CT_BONE + (1 - CT_BONE) * bone**0.7) * solid
    return np.concatenate([ramp(grey, CT_RAMP), torso[..., None]], axis=-1)


def chest_slice() -> dict:
    """A slice through the chest, seen from the feet with the front on top,
    the way a CT is shown."""
    scene = new_scene()
    body, skeleton = load_model()
    figure = as_one_skin("figure", [body.data])
    low, high = SLICE_LEVEL - SLICE_DEPTH / 2, SLICE_LEVEL + SLICE_DEPTH / 2
    slab = copy_between(figure, "slab", low, high)
    bones = copy_between(skeleton, "slab-bones", low, high)
    keep_middle_pieces(bones, SLICE_HALF_WIDTH)
    size = (
        round(SLICE["width"] * SLICE_DENSITY),
        round(SLICE["height"] * SLICE_DENSITY),
    )
    middle = (*SLICE["middle"], SLICE_LEVEL)
    view = View(middle, (0, 0, -1), (0, -1, 0), size).showing(SLICE["width"])
    view.aim(scene)
    soft = thickness(scene, view, "slice-body", [slab]) / SLICE_DEPTH
    bone = thickness(scene, view, "slice-bone", [bones]) / SLICE_DEPTH
    save_picture(ct(SliceGrid(view), soft, bone), ASSETS / "home-scan-slice.webp")
    return {"width": SLICE["width"], "height": SLICE["height"], "level": SLICE_LEVEL}


# ------------------------------------------------------------- the numbers


def written(value: object) -> str:
    """A number, a text, or a short list of them, as JavaScript on one line."""
    if isinstance(value, (list, tuple)):
        return f"[{', '.join(written(item) for item in value)}]"
    if isinstance(value, float):
        return f"{value:g}"
    return json.dumps(value)


def entry(key: str, value: object, indent: str) -> str:
    """One `key: value,` of an object, broken over lines where the project's
    formatter (Prettier, 80 columns) would break it."""
    start = f"{indent}{key}: "
    if isinstance(value, dict):
        return f"{start}{as_javascript(value, indent)},\n"
    line = f"{start}{written(value)},"
    if len(line) <= 80:
        return f"{line}\n"
    if isinstance(value, str):
        # A long text goes under its key, unless the key is very short.
        return (
            f"{line}\n"
            if len(key) < 5
            else f"{indent}{key}:\n{indent}  {line[len(start):]}\n"
        )
    items = "".join(f"{indent}  {written(item)},\n" for item in value)
    return f"{start}[\n{items}{indent}],\n"


def as_javascript(value: dict, indent: str = "") -> str:
    """An object, written out over several lines."""
    entries = "".join(entry(key, item, f"{indent}  ") for key, item in value.items())
    return f"{{\n{entries}{indent}}}"


def write_geometry(geometry: dict) -> None:
    GEOMETRY_FILE.write_text(
        "// Made by tools/home-workflow-art/render.py: do not edit by hand.\n"
        "// Where the home tiles' scan pictures sit in the home figure's model\n"
        "// (in its units: it stands 1.8 tall to the neck), and the lines drawn\n"
        "// round its block, in that picture's pixels.\n"
        f"export const SCAN = {as_javascript(geometry)};\n"
    )
    print(f"home-workflow-art: wrote {GEOMETRY_FILE}")


def main() -> None:
    PASSES.mkdir(parents=True, exist_ok=True)
    write_geometry({"front": front(), "slice": chest_slice(), "volume": volume()})


main()
