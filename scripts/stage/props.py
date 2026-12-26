"""Renders the four service models for /services: a small podium with one object on it, on transparency.

blender -b --factory-startup -P scripts/stage/props.py -- out=/tmp/props [only=stage,booth,light,camera] [size=900] [s=128]
Each model becomes OUT/NAME.png; the site uses them as assets/img/stage/service-NAME.webp.
"""
import bpy, math, os, sys
from mathutils import Matrix, Vector

opt = dict(a.split('=', 1) for a in sys.argv[sys.argv.index('--') + 1:])
TAU = math.tau


def mat(name, color, rough=.4, metal=0., glow=0.):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value, b.inputs['Metallic'].default_value = rough, metal
    if glow:
        b.inputs['Emission Color'].default_value, b.inputs['Emission Strength'].default_value = (*color, 1), glow
    return m


def finish(o, m, bevel=0.):
    o.data.materials.append(m)
    if bevel:
        b = o.modifiers.new('b', 'BEVEL')
        b.width, b.segments, b.limit_method = bevel, 4, 'ANGLE'
    for p in o.data.polygons:
        p.use_smooth = True
    o.data.set_sharp_from_angle(angle=.6)
    return o


def box(size, loc, m, bevel=.012, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.data.transform(Matrix.Diagonal((*size, 1)))
    return finish(o, m, bevel)


def rod(a, b, r, m, r2=None, bevel=0., sides=48):
    """Cylinder (or cone, with r2) from a to b."""
    a, b = Vector(a), Vector(b)
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=r, radius2=r if r2 is None else r2, depth=(b - a).length, location=(a + b) / 2, rotation=(b - a).to_track_quat('Z', 'Y').to_euler())
    return finish(bpy.context.object, m, bevel)


def ring(r, t, loc, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=r, minor_radius=t, major_segments=96, minor_segments=16, location=loc, rotation=rot)
    return finish(bpy.context.object, m)


def truss(a, b, m, w=.03, step=.1):
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    u = d.cross(Vector((0, 0, 1)) if abs(d.z) < .9 else Vector((0, 1, 0))).normalized() * w
    v = d.cross(u).normalized() * w
    corners = [u + v, u - v, -u - v, -u + v]
    for c in corners:
        rod(a + c, b + c, .0075, m, sides=10)
    n = max(1, round((b - a).length / step))
    for i in range(n):
        p, q = a + (b - a) * (i / n), a + (b - a) * ((i + 1) / n)
        for k in range(4):
            x, y = corners[k], corners[(k + 1) % 4]
            rod(p + (x if i % 2 else y), q + (y if i % 2 else x), .004, m, sides=8)


def setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    globals().update(
        dark=mat('dark', (.022, .025, .034), .38, .35), mid=mat('mid', (.075, .085, .11), .42, .4), rubber=mat('rubber', (.012, .012, .014), .6),
        gold=mat('gold', (.83, .55, .2), .24, 1), steel=mat('steel', (.62, .64, .68), .26, 1), navy=mat('navy', (.018, .045, .12), .45),
        cloth=mat('cloth', (.03, .06, .15), .85), glass=mat('glass', (.01, .014, .03), .04, .2), lamp=mat('lamp', (1, .8, .5), .3, 0, 14),
        edge=mat('edge', (1, .66, .26), .3, 0, 5), screen=mat('screen', (.08, .26, .85), .3, 0, 1.3), stripe=mat('stripe', (1, .64, .25), .3, 0, 3.2), pale=mat('pale', (.8, .86, 1), .3, 0, 1.6))
    rod((0, 0, -.2), (0, 0, 0), 1.3, dark, bevel=.02, sides=128)
    rod((0, 0, -.34), (0, 0, -.2), 1.42, dark, bevel=.02, sides=128)
    ring(1.305, .011, (0, 0, -.045), edge)


# ---------- the four objects ----------
def stage():
    box((2.0, 1.2, .16), (0, .05, .08), dark)
    box((2.0, .012, .02), (0, -.555, .145), edge, 0)
    for i in range(3):
        box((.42, .1, .05 * (i + 1)), (-.55, -.86 + i * .1, .025 * (i + 1)), mid, .006)
    for x in (-.95, .95):
        for y in (-.42, .52):
            truss((x, y, .16), (x, y, 1.42), steel)
            box((.12, .12, .02), (x, y, .17), steel, .004)
        truss((x, -.5, 1.42), (x, .6, 1.42), steel)
    truss((-1.26, -.42, 1.42), (1.26, -.42, 1.42), steel)  # long enough to carry the speakers
    truss((-1.03, .52, 1.42), (1.03, .52, 1.42), steel)
    box((1.62, .05, .82), (0, .5, .78), rubber)
    box((1.56, .01, .76), (0, .47, .78), navy, 0)
    for i in range(27):
        h = .16 + .5 * abs(math.sin(i * 1.7) * math.cos(i * .63)) ** 1.1
        box((.012 + .012 * (i % 3), .008, h), (-.73 + i * .0562, .462, .72 + .05 * math.sin(i)), stripe if i % 4 else screen, 0)
    for i in range(5):
        x = -.72 + i * .36
        rod((x, -.42, 1.37), (x, -.42, 1.31), .012, dark, sides=12)
        lean = -x * .25
        rod((x, -.42, 1.32), (x + lean * .5, -.33, 1.18), .042, dark, .05, .006)
        rod((x + lean * .5, -.33, 1.18), (x + lean * .51, -.328, 1.176), .043, lamp)
    for x in (-1.13, 1.13):
        rod((x * .985, -.45, 1.42), (x * .985, -.45, 1.28), .008, steel, sides=10)
        for i in range(6):
            box((.17, .12, .068), (x * .985, -.46 - i * i * .003, 1.27 - i * .076), dark, .008, (i * .05, 0, 0))
        box((.2, .2, .32), (x, -.4, .16), dark)
    box((.4, .3, .1), (0, .25, .21), mid)
    rod((0, .23, .33), (0, .13, .33), .085, gold)
    for x, z, r in ((-.09, .43, .045), (.08, .43, .045), (.17, .32, .06)):
        rod((x, .24, z - .04), (x, .24, z + .02), r, steel)
    for x in (-.45, 0, .45):
        rod((x, -.3, .16), (x, -.3, .44), .006, steel, sides=10)
        rod((x, -.3, .44), (x, -.37, .47), .012, gold, sides=16)
        box((.17, .1, .06), (x, -.45, .19), dark, .008, (.4, 0, 0))


def booth():
    box((2.0, 1.6, .05), (0, 0, .025), cloth)
    box((2.0, .07, 1.3), (0, .74, .7), navy)
    box((.07, 1.0, 1.3), (-.97, .28, .7), navy)
    box((2.06, .12, .2), (0, .72, 1.42), dark)
    box((1.0, .02, .035), (0, .655, 1.42), edge, .004)
    box((.86, .03, .56), (.28, .69, .82), rubber)
    box((.8, .01, .5), (.28, .672, .82), screen, 0)
    for i, h in enumerate((.12, .2, .16, .3, .26, .38)):
        box((.07, .008, h), (.02 + i * .105, .664, .62 + h / 2), stripe if i % 2 else pale, 0)
    for i in range(4):
        box((.02, .72, .02), (-.925, .28, .4 + i * .2), gold, .004)
    for x in (-.45, .3, .85):
        rod((x, .66, 1.5), (x, .42, 1.62), .01, steel, sides=12)
        rod((x, .42, 1.63), (x, .47, 1.53), .04, dark, .05, .005)
        rod((x, .47, 1.53), (x, .4705, 1.529), .043, lamp)
    # reception counter
    box((.8, .34, .56), (.52, -.18, .33), mid, .03)
    box((.88, .42, .035), (.52, -.18, .625), gold, .01)
    box((.6, .01, .02), (.52, -.356, .14), edge, 0)
    box((.2, .02, .14), (.62, -.14, .73), dark, .008, (-.25, 0, 0))
    box((.18, .004, .12), (.62, -.153, .732), pale, 0, (-.25, 0, 0))
    # lectern with a gooseneck microphone
    box((.3, .24, .6), (-.42, -.3, .35), dark, .03)
    box((.38, .3, .03), (-.42, -.31, .67), gold, .008, (.28, 0, 0))
    rod((-.42, -.22, .68), (-.42, -.25, .86), .007, steel, sides=12)
    rod((-.42, -.25, .86), (-.42, -.32, .92), .007, steel, sides=12)
    rod((-.42, -.32, .92), (-.42, -.37, .945), .017, rubber)
    box((.13, .006, .13), (-.42, -.425, .42), gold, .01)
    # roll-up banner
    box((.36, .1, .035), (-.66, .28, .07), steel, .01)
    box((.33, .008, .88), (-.66, .28, .53), pale, 0)
    box((.33, .01, .3), (-.66, .274, .72), navy, 0)
    box((.2, .012, .02), (-.66, .27, .5), gold, 0)
    for x, y in ((.1, .26), (.72, .3)):
        rod((x, y, .05), (x, y, .065), .1, steel)
        rod((x, y, .06), (x, y, .36), .012, steel, sides=16)
        rod((x, y, .36), (x, y, .4), .105, cloth, bevel=.014)


def light():
    box((1.0, .78, .24), (0, 0, .15), dark, .05)
    box((.9, .7, .03), (0, 0, .285), mid, .012)
    box((.34, .01, .1), (-.18, -.393, .17), screen, .004)
    for i in range(4):
        rod((.12 + i * .075, -.39, .17), (.12 + i * .075, -.402, .17), .022, steel, bevel=.004)
    for x in (-.52, .52):
        box((.05, .34, .05), (x, 0, .17), rubber, .02)
    rod((0, 0, .29), (0, 0, .37), .3, mid, bevel=.015)
    box((.98, .26, .12), (0, 0, .43), dark, .045)
    for x in (-.46, .46):
        box((.12, .3, .82), (x, 0, .8), dark, .05)
        s = 1 if x > 0 else -1
        rod((x + s * .055, 0, 1.03), (x + s * .075, 0, 1.03), .11, gold, bevel=.006)
        rod((x + s * .07, 0, 1.03), (x + s * .082, 0, 1.03), .055, dark, bevel=.004)
    # head, tipped up and towards the viewer
    c, d = Vector((0, 0, 1.03)), Vector((-.1, -.8, .5)).normalized()
    p = lambda k: c + d * k
    rod(p(-.42), p(-.3), .2, dark, .3, .02)
    rod(p(-.3), p(.2), .33, dark, .35, .02)
    for k in range(6):
        rod(p(-.29 + k * .042), p(-.272 + k * .042), .345, mid, bevel=.004)
    rod(p(.2), p(.42), .35, mid, .37, .012)
    rod(p(.42), p(.47), .375, gold, .375, .012)
    rod(p(.465), p(.472), .335, rubber)
    rod(p(.47), p(.476), .3, lamp)
    q = d.to_track_quat('Z', 'Y')
    for r, n in ((.105, 6), (.215, 12)):  # lens cells over the lamp
        for k in range(n):
            o = c + d * .478 + q @ Vector((r * math.cos(TAU * k / n), r * math.sin(TAU * k / n), 0))
            ring(.05, .008, o, rubber, q.to_euler())
    ring(.05, .008, c + d * .478, rubber, q.to_euler())


def camera():
    hub = Vector((0, 0, .86))
    for k in range(3):
        a = TAU * k / 3 + .55
        out = Vector((math.cos(a), math.sin(a), 0))
        knee, foot = hub + out * .36 - Vector((0, 0, .42)), out * .78
        for s in (-1, 1):
            side = Vector((-out.y, out.x, 0)) * .032 * s
            rod(hub + out * .07 + side, knee + side, .014, dark, sides=20)
        rod(hub + out * .3 - Vector((0, 0, .34)), foot + Vector((0, 0, .03)), .017, steel, sides=20)
        box((.09, .06, .05), knee, gold, .012, (0, 0, a))
        rod(foot, foot + Vector((0, 0, .035)), .035, rubber, bevel=.008)
        rod((0, 0, .36), foot * .58 + Vector((0, 0, .3)), .008, steel, sides=12)
    rod((0, 0, .8), (0, 0, .92), .1, dark, bevel=.015)
    rod((0, 0, .92), (0, 0, 1.0), .085, mid, bevel=.012)
    box((.2, .3, .08), (0, 0, 1.03), dark, .02)
    rod((-.1, 0, 1.02), (-.13, 0, 1.02), .05, gold, bevel=.005)
    rod((.08, .12, 1.02), (.34, .62, .82), .012, steel, sides=16)
    rod((.28, .505, .867), (.36, .66, .803), .021, rubber, bevel=.006)
    # body on a rail plate, lens towards the viewer (-Y)
    box((.24, .5, .03), (0, -.03, 1.085), steel, .008)
    box((.27, .4, .29), (0, .07, 1.25), dark, .03)
    box((.02, .3, .2), (-.14, .07, 1.25), mid, .008)
    for i in range(5):
        box((.008, .2, .012), (-.152, .09, 1.18 + i * .034), rubber, .002)
    box((.17, .13, .22), (0, .33, 1.25), mid, .025)
    box((.05, .02, .02), (-.05, .4, 1.33), stripe, .004)
    for r, a, b, m in ((.115, -.13, -.17, steel), (.105, -.17, -.24, dark), (.12, -.24, -.29, rubber), (.112, -.29, -.33, dark), (.128, -.33, -.39, rubber), (.12, -.39, -.45, dark)):
        rod((0, a, 1.24), (0, b, 1.24), r, m, bevel=.006)
    ring(.1215, .004, (0, -.31, 1.24), gold, (math.pi / 2, 0, 0))
    rod((0, -.45, 1.24), (0, -.452, 1.24), .1, glass)
    ring(.075, .004, (0, -.453, 1.24), screen, (math.pi / 2, 0, 0))
    for x in (-.065, .065):
        rod((x, .1, 1.075), (x, -.55, 1.075), .009, steel, sides=16)
    # matte box
    for z in (1.055, 1.425):
        box((.42, .14, .018), (0, -.52, z), dark, .005)
    for x in (-.205, .205):
        box((.018, .14, .385), (x, -.52, 1.24), dark, .005)
    box((.44, .2, .014), (0, -.62, 1.47), dark, .004, (-.45, 0, 0))
    # handle, monitor, microphone
    for y in (-.06, .2):
        box((.035, .035, .09), (0, y, 1.43), dark, .008)
    rod((0, -.14, 1.48), (0, .26, 1.48), .022, rubber, bevel=.008)
    rod((-.02, .02, 1.48), (-.2, -.02, 1.6), .009, steel, sides=12)
    box((.32, .03, .2), (-.3, -.02, 1.64), dark, .012, (0, 0, -.35))
    box((.28, .004, .16), (-.306, -.037, 1.64), screen, 0, (0, 0, -.35))
    for i, h in enumerate((.04, .08, .06, .11, .07)):
        x = -.4 + i * .045
        box((.02, .004, h), (x, -.041 + (-.3 - x) * -.365 * -1, 1.58 + h / 2), stripe, 0, (0, 0, -.35))
    rod((.12, -.3, 1.5), (.12, .12, 1.5), .02, rubber, bevel=.008)
    rod((.05, .02, 1.46), (.12, .02, 1.5), .008, steel, sides=12)


VIEWS = {  # camera position, aim height, lens
    'stage': ((-2.6, -6.6, 3.1), .42, 88), 'booth': ((-1.4, -6.9, 3.3), .42, 88),
    'light': ((-2.6, -6.6, 2.5), .46, 88), 'camera': ((-3.6, -6.1, 2.5), .84, 70)}
SCALE = {'light': 1.12, 'camera': 1.3}  # how much bigger than modelled the object stands on its podium


def render(name):
    setup()
    podium = set(bpy.data.objects)
    globals()[name]()
    for o in set(bpy.data.objects) - podium:
        o.matrix_world = Matrix.Scale(SCALE.get(name, 1), 4) @ o.matrix_world
    S = bpy.context.scene
    pos, height, lens = VIEWS[name]
    cd = bpy.data.cameras.new('cam')
    cam = bpy.data.objects.new('cam', cd)
    S.collection.objects.link(cam)
    S.camera, cam.location, cd.lens = cam, pos, lens
    cam.rotation_euler = (Vector((0, 0, height)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    for loc, color, energy, size in (((-3.2, -3.4, 4.6), (1, .84, .62), 420, 2.2), ((3.6, 2.6, 3.4), (.42, .6, 1), 620, 2), ((-3.4, 3, 2.2), (1, .7, .36), 300, 1.6), ((2.4, -4.6, 1.6), (.5, .65, 1), 90, 3)):
        d = bpy.data.lights.new('area', 'AREA')
        d.color, d.energy, d.size = color, energy, size
        o = bpy.data.objects.new('area', d)
        S.collection.objects.link(o)
        o.location = loc
        o.rotation_euler = (Vector((0, 0, .6)) - o.location).to_track_quat('-Z', 'Y').to_euler()
    w = bpy.data.worlds.new('w')
    S.world, w.use_nodes = w, True
    w.node_tree.nodes['Background'].inputs[0].default_value = (.02, .034, .07, 1)
    S.render.engine = 'BLENDER_EEVEE'
    S.eevee.taa_render_samples, S.eevee.use_raytracing = int(opt.get('s', 128)), True
    S.render.film_transparent = True
    S.render.resolution_x = S.render.resolution_y = int(opt.get('size', 900))
    S.view_settings.view_transform, S.view_settings.look = 'AgX', 'AgX - Medium High Contrast'
    S.view_settings.exposure = float(opt.get('exp', .5))
    S.render.image_settings.file_format, S.render.image_settings.color_mode = 'PNG', 'RGBA'
    S.render.filepath = os.path.join(opt['out'], name + '.png')
    bpy.ops.render.render(write_still=True)
    print('DONE', name, flush=True)


os.makedirs(opt['out'], exist_ok=True)
for name in opt.get('only', 'stage,booth,light,camera').split(','):
    render(name)
