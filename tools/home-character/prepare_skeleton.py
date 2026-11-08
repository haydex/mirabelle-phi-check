"""Prepare Mirabelle's licensed anatomical homepage model with Blender.

Run with Blender 4.3+ (tested with 5.2.2):
  Blender --background --python tools/home-character/prepare_skeleton.py -- \
    --skeleton /path/to/ecorche.glb --skin /path/to/BodyParts3D-Skin.obj

The source meshes and generated assets are CC BY-SA 4.0. See
src/assets/home-skeleton.LICENSE.md for source URLs and attribution. This script
imports real anatomy, removes the head, aligns the real skin surface, smooths
normals, reduces only the skin's polygon count, and exports two simple meshes.
No anatomy is synthesized from primitive shapes.
"""

import argparse
import hashlib
import json
import struct
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skeleton", required=True, type=Path)
    parser.add_argument("--skin", required=True, type=Path)
    parser.add_argument("--output", type=Path, default=Path("src/assets/home-skeleton.glb"))
    parser.add_argument("--poster", type=Path, default=Path("src/assets/home-skeleton-poster.png"))
    parser.add_argument("--blend", type=Path, default=Path("output/home-character/home-skeleton.blend"))
    parser.add_argument("--manifest", type=Path, default=Path("tools/home-character/home-skeleton.manifest.json"))
    parser.add_argument("--samples", type=int, default=96)
    parser.add_argument("--poster-only", action="store_true", help="Render the existing exported GLB without regenerating it")
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])


def bounds(obj):
    pts = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
    return [[min(p[i] for p in pts) for i in range(3)], [max(p[i] for p in pts) for i in range(3)]]


def select(objects):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def world_bake(obj):
    obj.data.transform(obj.matrix_world)
    obj.parent = None
    obj.matrix_world.identity()


def join(objects, name):
    select(objects)
    bpy.ops.object.join()
    result = bpy.context.view_layer.objects.active
    result.name = name
    # A joined object no longer represents its formerly active individual bone.
    for key in list(result.keys()):
        del result[key]
    result.data.name = name + "_anatomy"
    for poly in result.data.polygons:
        poly.use_smooth = True
    result.data.materials.clear()
    return result


def finalize_glb_metadata(path):
    data = path.read_bytes()
    json_length = struct.unpack_from("<I", data, 12)[0]
    model = json.loads(data[20 : 20 + json_length])
    model["asset"]["copyright"] = (
        "Écorché / BodyParts3D © The Database Center for Life Science / "
        "Z-Anatomy by Gauthier Kervyn; adapted for Mirabelle; CC BY-SA 4.0"
    )
    for node in model.get("nodes", []):
        if node.get("name") in ("skeleton", "body"):
            node["extras"] = {
                "license": "CC-BY-SA-4.0",
                "attribution": "Écorché / BodyParts3D / Z-Anatomy; adapted for Mirabelle",
                "anatomical_layer": "skeleton" if node["name"] == "skeleton" else "skin",
            }
    payload = json.dumps(model, ensure_ascii=False, separators=(",", ":")).encode()
    payload += b" " * (-len(payload) % 4)
    remainder = data[20 + json_length :]
    result = struct.pack("<4sII", b"glTF", 2, 20 + len(payload) + len(remainder))
    result += struct.pack("<I4s", len(payload), b"JSON") + payload + remainder
    path.write_bytes(result)


def cut_above(obj, height):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.bisect_plane(
        bm,
        geom=list(bm.verts) + list(bm.edges) + list(bm.faces),
        dist=0.000001,
        plane_co=(0, 0, height),
        plane_no=(0, 0, 1),
        clear_outer=True,
        clear_inner=False,
    )
    # The neck is intentionally flat and empty above this plane. Only close
    # new cut edges, rather than filling unrelated original skin topology.
    cut_edges = [edge for edge in bm.edges if edge.is_boundary and all(abs(v.co.z - height) < 0.00001 for v in edge.verts)]
    if cut_edges:
        bmesh.ops.holes_fill(bm, edges=cut_edges, sides=0)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def principled_material(name, color, alpha=1):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Metallic"].default_value = 0.12
    bsdf.inputs["Roughness"].default_value = 0.3
    bsdf.inputs["Alpha"].default_value = alpha
    bsdf.inputs["Emission Color"].default_value = (0.025, 0.45, 0.52, 1)
    bsdf.inputs["Emission Strength"].default_value = 0.12
    mat.diffuse_color = (*color, alpha)
    if alpha < 1:
        mat.surface_render_method = "DITHERED"
    return mat


def aim(obj, point):
    obj.rotation_euler = (Vector(point) - obj.location).to_track_quat("-Z", "Y").to_euler()


def area_light(name, location, color, power, size, target=(0, 0, 1.3)):
    data = bpy.data.lights.new(name, "AREA")
    data.color = color
    data.energy = power
    data.shape = "DISK"
    data.size = size
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    aim(obj, target)
    return obj


def studio_scene(skeleton, body, args):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = args.samples
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 768
    scene.render.resolution_y = 1024
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.world = bpy.data.worlds.new("Quiet midnight studio")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.008, 0.025, 0.04, 1)
    scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0.3

    bone_mat = skeleton.data.materials[0]
    bone_bsdf = bone_mat.node_tree.nodes.get("Principled BSDF")
    bone_bsdf.inputs["Base Color"].default_value = (0.025, 0.46, 0.56, 1)
    bone_bsdf.inputs["Metallic"].default_value = 0.16
    bone_bsdf.inputs["Roughness"].default_value = 0.28
    bone_bsdf.inputs["Emission Color"].default_value = (0.015, 0.4, 0.5, 1)
    bone_bsdf.inputs["Emission Strength"].default_value = 0.2

    # A Fresnel-lit real skin surface leaves the authentic ribs, vertebrae,
    # and pelvis visible while keeping a soft cyan outline around the body.
    shell_mat = bpy.data.materials.new("Cyan skin Fresnel studio material")
    shell_mat.use_nodes = True
    nodes = shell_mat.node_tree.nodes
    links = shell_mat.node_tree.links
    nodes.clear()
    output = nodes.new("ShaderNodeOutputMaterial")
    transparent = nodes.new("ShaderNodeBsdfTransparent")
    emission = nodes.new("ShaderNodeEmission")
    emission.inputs[0].default_value = (0.01, 0.72, 0.82, 1)
    emission.inputs[1].default_value = 0.8
    fresnel = nodes.new("ShaderNodeFresnel")
    fresnel.inputs[0].default_value = 1.14
    soften = nodes.new("ShaderNodeMath")
    soften.operation = "MULTIPLY_ADD"
    soften.inputs[1].default_value = 0.7
    soften.inputs[2].default_value = 0.012
    blend = nodes.new("ShaderNodeMixShader")
    links.new(fresnel.outputs[0], soften.inputs[0])
    links.new(soften.outputs[0], blend.inputs[0])
    links.new(transparent.outputs[0], blend.inputs[1])
    links.new(emission.outputs[0], blend.inputs[2])
    links.new(blend.outputs[0], output.inputs[0])
    body.data.materials.clear()
    body.data.materials.append(shell_mat)

    area_light("Cyan key", (-1.3, -2.0, 2.4), (0.12, 0.85, 1.0), 72, 2.0)
    area_light("Glacial rim", (1.2, 0.9, 2.0), (0.05, 0.75, 1.0), 126, 1.8)
    area_light("Soft white frontal fill", (0.1, -2.4, 1.15), (0.55, 0.92, 1.0), 27, 2.5)
    area_light("Low cyan bounce", (-0.7, -0.5, 0.6), (0.0, 0.55, 0.8), 13.5, 1.2)

    camera_data = bpy.data.cameras.new("Editorial portrait camera")
    camera = bpy.data.objects.new("Editorial portrait camera", camera_data)
    bpy.context.collection.objects.link(camera)
    camera.location = (0.9, -4.2, 1.47)
    aim(camera, (0, 0, 1.42))
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = 1.45
    camera_data.lens = 70
    scene.camera = camera

    # The de-identification box is a preview aid and is omitted from the GLB;
    # the web renderer draws its own interactive mask outline.
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -0.005, 1.98))
    mask = bpy.context.object
    mask.name = "Preview head-region mask"
    mask.scale = (0.24, 0.23, 0.28)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    wire = mask.modifiers.new("Fine wire mask", "WIREFRAME")
    wire.thickness = 0.0011
    mask.data.materials.append(principled_material("Cyan mask", (0.01, 0.7, 0.8)))

    scene.use_nodes = True
    # Blender 5.2 stores the compositor as an explicit node-group datablock.
    # Older supported Blender releases expose the scene node tree directly.
    if hasattr(scene, "compositing_node_group"):
        compositor = bpy.data.node_groups.new("Mirabelle cyan portrait compositor", "CompositorNodeTree")
        scene.compositing_node_group = compositor
    else:
        compositor = scene.node_tree
    compositor.nodes.clear()
    layers = compositor.nodes.new("CompositorNodeRLayers")
    glow = compositor.nodes.new("CompositorNodeGlare")
    if hasattr(glow, "glare_type"):
        glow.glare_type = "FOG_GLOW"
        glow.quality = "HIGH"
        glow.threshold = 1.1
        glow.size = 7
        glow.mix = -0.8
    else:
        glow.inputs["Type"].default_value = "Fog Glow"
        glow.inputs["Quality"].default_value = "High"
        glow.inputs["Threshold"].default_value = 1.1
        glow.inputs["Strength"].default_value = 0.2
        glow.inputs["Size"].default_value = 0.6
    if hasattr(scene, "compositing_node_group"):
        compositor.interface.new_socket(name="Image", in_out="OUTPUT", socket_type="NodeSocketColor")
        composite = compositor.nodes.new("NodeGroupOutput")
    else:
        composite = compositor.nodes.new("CompositorNodeComposite")
    compositor.links.new(layers.outputs["Image"], glow.inputs["Image"])
    compositor.links.new(glow.outputs["Image"], composite.inputs["Image"])
    scene.render.filepath = str(args.poster.resolve())


def main():
    args = arguments()
    for dest in (args.output, args.poster, args.blend, args.manifest):
        dest.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    if args.poster_only:
        bpy.ops.import_scene.gltf(filepath=str(args.output.resolve()))
        skeleton = bpy.data.objects["skeleton"]
        body = bpy.data.objects["body"]
        studio_scene(skeleton, body, args)
        bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()), compress=True)
        bpy.ops.render.render(write_still=True)
        print("MIRABELLE_ANATOMY_POSTER", args.poster)
        return
    bpy.ops.import_scene.gltf(filepath=str(args.skeleton.resolve()))
    meshes = [obj for obj in bpy.data.objects if obj.type == "MESH"]
    retained = []
    removed = []
    for obj in meshes:
        if obj.get("layer") != "skeleton":
            bpy.data.objects.remove(obj, do_unlink=True)
            continue
        box = bounds(obj)
        name = obj.get("name", obj.name)
        neck = "cervical" in name.lower() or "axis" in name.lower() or name == "Atlas"
        head = not neck and (box[0][2] > 1.48 or name == "Hyoid bone")
        if head:
            removed.append(name)
            bpy.data.objects.remove(obj, do_unlink=True)
        else:
            world_bake(obj)
            retained.append(obj)
    skeleton = join(retained, "skeleton")
    # A single material gives the web renderer one skeletal draw call.
    skeleton.data.materials.append(principled_material("Cyan anatomy", (0.12, 0.65, 0.73)))

    # Read the source OBJ's raw coordinates explicitly. Blender's OBJ importer
    # applies a forward-axis conversion, which would rotate this already-Z-up
    # dataset before the independently documented source alignment transform.
    skin_vertices = []
    skin_faces = []
    for line in args.skin.read_text().splitlines():
        if line.startswith("v "):
            x, y, z = map(float, line.split()[1:4])
            # Upstream Écorché stage1 transform in Blender's Z-up coordinates.
            # FLOOR is Skin.minZ; YREF is the original femoral-head center.
            skin_vertices.append((x / 1000, (y + 79.3117518) / 1000, (z + 78.1112) / 1000))
        elif line.startswith("f "):
            skin_faces.append(tuple(int(part.split("/")[0]) - 1 for part in line.split()[1:]))
    skin_data = bpy.data.meshes.new("BodyParts3D real skin surface")
    skin_data.from_pydata(skin_vertices, [], skin_faces)
    skin_data.update()
    body = bpy.data.objects.new("body", skin_data)
    bpy.context.collection.objects.link(body)
    cut_above(body, 1.54)
    select([body])
    decimate = body.modifiers.new("Web skin surface", "DECIMATE")
    decimate.ratio = 0.25
    decimate.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=decimate.name)
    for poly in body.data.polygons:
        poly.use_smooth = True
    body.data.materials.append(principled_material("Translucent cyan skin", (0.02, 0.7, 0.8), alpha=0.04))

    # Retain source anatomical proportions, normalization only. Blender's glTF
    # exporter converts Z-up/-Y-front to glTF Y-up/+Z-front automatically.
    max_height = bounds(skeleton)[1][2]
    scale = 1.8 / max_height
    for obj in (skeleton, body):
        for vertex in obj.data.vertices:
            vertex.co *= scale
        obj.data.update()
        obj["license"] = "CC-BY-SA-4.0"
        obj["attribution"] = "Écorché / BodyParts3D / Z-Anatomy; adapted for Mirabelle"
    select([skeleton, body])
    bpy.ops.export_scene.gltf(
        filepath=str(args.output.resolve()),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_extras=True,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_texcoords=False,
        export_normals=True,
    )
    finalize_glb_metadata(args.output)
    manifest = {
        "source": "https://github.com/Charleeh/ecorche/tree/320805e06aee51e2e6f6b22533eb2a59d43f2d4d",
        "license": "CC-BY-SA-4.0",
        "source_sha256": hashlib.sha256(args.skeleton.read_bytes()).hexdigest(),
        "skin_sha256": hashlib.sha256(args.skin.read_bytes()).hexdigest(),
        "blender_version": bpy.app.version_string,
        "removed_head_structures": sorted(removed),
        "retained_skeletal_structures": len(retained),
        "axis": "glTF Y-up, +Z anatomical front; feet near Y=0",
        "meshes": {},
        "output_bytes": args.output.stat().st_size,
    }
    for obj in (skeleton, body):
        box = bounds(obj)
        manifest["meshes"][obj.name] = {
            "vertices": len(obj.data.vertices),
            "triangles": sum(len(poly.vertices) - 2 for poly in obj.data.polygons),
            "bounds_gltf": [[box[0][0], box[0][2], -box[1][1]], [box[1][0], box[1][2], -box[0][1]]],
        }
    args.manifest.write_text(json.dumps(manifest, indent=2) + "\n")
    studio_scene(skeleton, body, args)
    # Packed project is independently editable and includes the actual lights,
    # shaders, anatomy, and portrait camera used for the fallback poster.
    bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()), compress=True)
    bpy.ops.render.render(write_still=True)
    print("MIRABELLE_ANATOMY_EXPORT", json.dumps(manifest))


if __name__ == "__main__":
    main()
