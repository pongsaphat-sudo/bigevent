"""Builds and renders the looping concert stage behind the Bigevent homepage hero.

blender -b --factory-startup -P scripts/stage/stage.py -- view=desk layer=back start=0 end=239 out=/tmp/desk
  view   desk | mob          camera framing (desk keeps the left side calm for the copy)
         about | services | work | contact   one still each for the headers of the inner pages (see SHOTS)
  layer  back | front        back = the whole show, front = a close row of people on transparency for parallax
  start/end                  frames of the loop; existing files are skipped, so a run can resume
  loop                       frames in the 8-second loop: 240 (30 a second, default) or 480 (60 a second)
  cache  FILE.blend          keeps the crowd bodies between runs (building them takes about a minute)
  s, beam, spot, rim, led, bloom, exp   optional look settings; the defaults are what the site uses

The files on the site: view=desk loop=480 (0-479, encode with count=480 fps=60) and view=mob (0-239), frame 0 of each as the
poster in assets/img/stage/, and frame 0 of layer=front s=64, bottom 480 px, as crowd-front.webp.
"""
import bpy, bmesh, math, os, random, sys, time
from mathutils import Vector

opt = dict(a.split('=', 1) for a in sys.argv[sys.argv.index('--') + 1:])
VIEW = opt.get('view', 'desk')
MOB = VIEW == 'mob'
# Same set, other camera positions. crowd = how far back people stand, wide = half the width they fill.
SHOTS = {
    'about': dict(cam=(.9, 5.0, 2.7), aim=(1.5, -12, 5.7), lens=22, focus=5, fstop=2.8, crowd=-36, wide=24),
    'services': dict(cam=(-6.4, -7.2, 2.0), aim=(-1.6, 1.6, 6.3), lens=27, focus=9.5, fstop=.9, crowd=-9, wide=17),
    'work': dict(cam=(-11, -27, 11), aim=(-5.6, 0, 3.6), lens=31, focus=29, fstop=2.8, crowd=-25, wide=27),
    'contact': dict(cam=(-1.6, -9.5, 2.5), aim=(-2.6, 3, 4.2), lens=25, focus=11, fstop=2, crowd=None, wide=0),
}
SHOT = SHOTS.get(VIEW)
LAYER = opt.get('layer', 'back')
LOOP = int(opt.get('loop', 240))
TAU = math.tau
rnd = random.Random(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
animate = []  # callables taking the loop phase t in [0, 1)


def link(o, front=False):
    S.collection.objects.link(o)
    o['front'] = front
    return o


# ---------- materials ----------
def mat(name, color, rough=.5, metal=0., emit=None, strength=0.):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = strength
    return m


steel = mat('steel', (.35, .36, .38), .32, 1)
black = mat('black', (.012, .012, .014), .45)
floor = mat('floor', (.01, .011, .014), .13)
ground = mat('ground', (0, 0, 0), 1)
ground.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = 0
band = mat('band', (.004, .004, .005), .5)
lens_warm = mat('lens_warm', (1, 1, 1), .3, 0, (1, .82, .52), 45)
lens_cool = mat('lens_cool', (1, 1, 1), .3, 0, (.62, .78, 1), 45)
phone = mat('phone', (0, 0, 0), .3, 0, (.5, .66, 1), .8)

crowd = mat('crowd', (.02, .02, .02), .75)
n = crowd.node_tree
info, ramp = n.nodes.new('ShaderNodeObjectInfo'), n.nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.interpolation = 'CONSTANT'
e = ramp.color_ramp.elements
e[0].color = (.012, .012, .016, 1)
e[1].position, e[1].color = .88, (.04, .04, .044, 1)
for p, c in ((.35, (.014, .017, .028, 1)), (.6, (.018, .013, .013, 1))):
    e.new(p).color = c
n.links.new(info.outputs['Random'], ramp.inputs['Fac'])
n.links.new(ramp.outputs['Color'], n.nodes['Principled BSDF'].inputs['Base Color'])


# ---------- helpers ----------
def box(size, loc, m, bevel=0., rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.data.transform(__import__('mathutils').Matrix.Diagonal((*size, 1)))
    o.data.materials.append(m)
    if bevel:
        b = o.modifiers.new('b', 'BEVEL')
        b.width, b.segments = bevel, 2
    return o


def cyl(r, d, loc, m, rot=(0, 0, 0), parent=None):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=d, location=loc, rotation=rot, vertices=28)
    o = bpy.context.object
    o.data.materials.append(m)
    o.parent = parent
    return o


tubes = {}
for key, depth in (('chord', .028), ('lace', .014)):
    c = bpy.data.curves.new(key, 'CURVE')
    c.dimensions, c.bevel_depth, c.bevel_resolution = '3D', depth, 1
    c.materials.append(steel)
    link(bpy.data.objects.new(key, c))
    tubes[key] = c


def tube(kind, a, b):
    s = tubes[kind].splines.new('POLY')
    s.points.add(1)
    s.points[0].co, s.points[1].co = (*a, 1), (*b, 1)


def truss(a, b, w=.24):
    a, b = Vector(a), Vector(b)
    d = b - a
    length = d.length
    d.normalize()
    up = Vector((0, 0, 1)) if abs(d.z) < .9 else Vector((0, 1, 0))
    u = d.cross(up).normalized() * w
    v = d.cross(u).normalized() * w
    corners = [u + v, u - v, -u - v, -u + v]
    for c in corners:
        tube('chord', a + c, b + c)
    count = max(1, int(length / .5))
    for i in range(count):
        p, q = a + d * (length * i / count), a + d * (length * (i + 1) / count)
        for k in range(4):
            x, y = corners[k], corners[(k + 1) % 4]
            tube('lace', p + (x if i % 2 else y), q + (y if i % 2 else x))
            tube('lace', p + x, p + y)


# ---------- people: primitives fused by a voxel remesh ----------
def ellipsoid(bm, c, r, axes=None):
    for v in bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=10, radius=1)['verts']:
        p = Vector((v.co.x * r[0], v.co.y * r[1], v.co.z * r[2]))
        v.co = Vector(c) + (axes[0] * p.x + axes[1] * p.y + axes[2] * p.z if axes else p)


def capsule(bm, a, b, ra, rb):
    a, b = Vector(a), Vector(b)
    q = (b - a).to_track_quat('Z', 'Y')
    for v in bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=ra, radius2=rb, depth=(b - a).length)['verts']:
        v.co = (a + b) / 2 + q @ v.co
    ellipsoid(bm, a, (ra,) * 3)
    ellipsoid(bm, b, (rb,) * 3)


def hand(bm, wrist, d, side, r, fist):
    d = d.normalized()
    x = Vector((side, 0, 0))
    x = (x - d * x.dot(d)).normalized()
    y = d.cross(x)
    ellipsoid(bm, wrist + d * .055, (.044, .022, .06), (x, y, d))
    if fist:
        ellipsoid(bm, wrist + d * .085, (.047, .04, .045), (x, y, d))
        return
    spread = r.uniform(.6, 1.3)
    for k, length in zip((-1.5, -.5, .5, 1.5), (.066, .082, .078, .06)):
        base = wrist + d * .1 + x * k * .021
        capsule(bm, base, base + (d + x * k * .13 * spread + y * r.uniform(-.1, .25)).normalized() * length, .0105, .009)
    capsule(bm, wrist + d * .035 - x * .04, wrist + d * .09 - x * .078, .013, .01)


POSES = ('down', 'open', 'down', 'phone', 'clap', 'down', 'fist', 'both', 'down', 'half', 'open', 'down')


def person(k, voxel):
    r = random.Random(100 + k)
    pose = POSES[k % len(POSES)]
    bm = bmesh.new()
    build = r.uniform(.92, 1.1)
    head = 1.545 + r.uniform(-.01, .015)
    tilt = r.uniform(-.02, .02)
    ellipsoid(bm, (tilt, .012, head), (.076, .095, .112))
    ellipsoid(bm, (tilt, .03, head - .06), (.056, .06, .055))
    for s in (-1, 1):
        ellipsoid(bm, (tilt + s * .08, .005, head - .01), (.012, .024, .032))
    style = {9: 0, 21: 4}.get(k, k % 6)  # 9 and 21 also play in the band
    crown = lambda w, d, h, up=.02: ellipsoid(bm, (tilt, -.014, head + up), (w, d, h))
    if style == 0:
        crown(.09, .106, .11)
    elif style == 1:  # long hair over the shoulders
        crown(.1, .11, .115)
        ellipsoid(bm, (tilt, -.045, head - .15), (.115, .06, .2))
    elif style == 2:  # cap
        crown(.092, .108, .08, .045)
        ellipsoid(bm, (tilt, .12, head + .035), (.068, .07, .012))
    elif style == 3:  # bun
        crown(.09, .104, .112)
        ellipsoid(bm, (tilt, -.06, head + .13), (.048, .048, .042))
    elif style == 4:  # curly
        for _ in range(26):
            u, v = r.uniform(0, TAU), r.uniform(-.25, 1)
            c = Vector((math.cos(u) * math.sqrt(1 - v * v) * .088, math.sin(u) * math.sqrt(1 - v * v) * .095 - .02, v * .1))
            ellipsoid(bm, Vector((tilt, 0, head + .025)) + c, (.034,) * 3)
    else:  # ponytail
        crown(.088, .103, .112)
        capsule(bm, (tilt, -.1, head + .06), (tilt, -.15, head - .02), .034, .04)
        capsule(bm, (tilt, -.15, head - .02), (tilt + .02, -.11, head - .2), .04, .018)
    capsule(bm, (0, -.015, 1.34), (tilt, 0, head - .07), .066, .056)
    wide = .165 * build
    for s in (-1, 1):  # sloping shoulders under a loose shirt
        capsule(bm, (s * .03, -.02, 1.41), (s * wide, -.01, 1.335), .058, .066)
    ellipsoid(bm, (0, 0, 1.22), (.195 * build, .122, .19))
    ellipsoid(bm, (0, 0, 1.02), (.18 * build, .12, .24))
    ellipsoid(bm, (0, -.01, .86), (.185 * build, .125, .14))
    for s in (-1, 1):
        capsule(bm, (s * .085, 0, .82), (s * .1, .01, .45), .078, .055)
        capsule(bm, (s * .1, .01, .45), (s * .1, -.02, .06), .053, .04)
        sh = Vector((s * .185 * build, 0, 1.325))
        lead = s > 0
        j = lambda q: r.uniform(-q, q)
        kind = {'open': 'up' if lead else 'down', 'fist': 'up' if lead else 'down', 'both': 'up', 'phone': 'phone', 'clap': 'clap', 'half': 'front'}.get(pose, 'down')
        el, wr = {
            'up': (sh + Vector((s * (.09 + j(.04)), .07, .25)), sh + Vector((s * (.05 + j(.07)), .13 + j(.05), .5))),
            'phone': (sh + Vector((s * .05, .2, .03)), Vector((s * .05, .30, 1.60))),
            'clap': (sh + Vector((s * .09, .13, .2)), Vector((s * .085, .2, 1.76))),
            'front': (sh + Vector((s * .09, .1, -.22)), sh + Vector((-s * .06, .26, -.08))),
            'down': (sh + Vector((s * .07, -.02, -.27)), sh + Vector((s * (.05 + j(.03)), .09, -.5))),
        }[kind]
        capsule(bm, sh, el, .058, .044)
        capsule(bm, sh, sh.lerp(el, .6), .066, .068)  # sleeve
        capsule(bm, el, wr, .041, .027)
        hand(bm, wr, (Vector((s * .02, .02, .2)) if kind == 'clap' else wr - el), s, r, pose == 'fist' or kind in ('phone', 'front'))
    me = bpy.data.meshes.new('raw')
    bm.to_mesh(me)
    bm.free()
    o = link(bpy.data.objects.new('raw', me))
    m = o.modifiers.new('fuse', 'REMESH')
    m.mode, m.voxel_size, m.use_smooth_shade = 'VOXEL', voxel, True
    m = o.modifiers.new('soft', 'SMOOTH')
    m.factor, m.iterations = .5, 2
    done = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    done.materials.clear()
    done.materials.append(crowd)
    bpy.data.objects.remove(o)
    return done, pose


cache = opt.get('cache')  # optional .blend that keeps the fused bodies between runs
if cache and os.path.exists(cache):
    with bpy.data.libraries.load(cache) as (src, dst):
        dst.meshes = sorted(src.meshes)
    bodies = dst.meshes
    for me in bodies:
        me.materials.clear()
        me.materials.append(crowd)
else:
    bodies = []
    for name, voxel in (('near', .015), ('far', .03)):
        for k in range(24):
            me = person(k, voxel)[0]
            me.name = f'{name}{k:02d}'
            bodies.append(me)
    if cache:
        bpy.data.libraries.write(cache, set(bodies))
far, near = ([(me, POSES[k % len(POSES)]) for k, me in enumerate(sorted((b for b in bodies if b.name.startswith(kind)), key=lambda b: b.name))] for kind in ('far', 'near'))
# ---------- structure ----------
W, H, D = 9.0, 8.6, 7.0
for y in (0, D):
    for x in (-W, W):
        truss((x, y, 0), (x, y, H))
    truss((-W - .6, y, H), (W + .6, y, H))
for x in (-W, -W / 3, W / 3, W):
    truss((x, -.6, H), (x, D + .6, H))
truss((-W, 3.2, H), (W, 3.2, H))

box((19, 8.4, 1.4), (0, 3.6, .7), black, .02)
box((18.9, 8.3, .03), (0, 3.6, 1.42), floor)
for i in range(11):
    box((1.72, .06, 1.2), (-9 + i * 1.8, -.63, .72), black, .02)
for x in (-4.5, 4.5):
    box((4, 2.4, .45), (x, 5, 1.66), black, .02)
box((3.4, 2.4, .7), (0, 5.2, 1.78), black, .02)
for x in (-5.6, -4.2, 4.2, 5.6):
    box((.95, .5, .95), (x, 5.4, 2.36), black, .04)
for x in (-6, -2.2, 2.2, 6):
    box((.9, .55, .38), (x, .1, 1.6), black, .03, (.35, 0, 0))

# drum kit (out of the way when the camera stands where the drummer sits)
if VIEW != 'about':
    cyl(.30, .42, (0, 4.7, 2.44), black, (math.pi / 2, 0, 0))
    cyl(.315, .03, (0, 4.5, 2.44), steel, (math.pi / 2, 0, 0))
    for x, z, r, d in ((-.22, 2.92, .15, .2), (.2, 2.92, .16, .22), (.66, 2.5, .21, .4), (-.62, 2.66, .18, .14)):
        cyl(r, d, (x, 4.9, z), steel, (-.25 if z > 2.9 else 0, 0, 0))
    for x, z in ((-1.0, 3.2), (1.05, 3.25), (-.6, 3.45)):
        cyl(.24, .012, (x, 5.1, z), steel, (-.22, .08, 0))
        cyl(.012, 1.3, (x, 5.1, z - .65), steel)
MICS = (0,) if VIEW == 'about' else (-3.2, 0, 3.2)
for x in MICS:
    cyl(.012, 1.45, (x, .75, 2.15), steel)
    cyl(.028, .15, (x, .8, 2.9), black, (1.2, 0, 0))

# speakers
for sx in (-1, 1):
    x = sx * (W + 1.6)
    for i in range(9):
        a = i * .045
        box((1.15, .62, .36), (x, -.4 - math.sin(a) * i * .2, H - .6 - i * .39), black, .03, (a, 0, 0))
    for i in range(3):
        box((1.2, 1, 1), (x, -.6, .5 + i * 1.02), black, .04)
    truss((x, .4, 0), (x, .4, H + .2), .2)


# ---------- LED wall: thin vertical light lines that flow and loop ----------
led_drivers = []


def led(w, h, loc, rz=0.):
    bpy.ops.mesh.primitive_plane_add(size=1, location=loc, rotation=(math.pi / 2, 0, rz))
    o = bpy.context.object
    o.scale = (w, h, 1)
    m = bpy.data.materials.new('led')
    m.use_nodes = True
    N, L = m.node_tree.nodes, m.node_tree.links
    N.clear()

    def node(kind, **values):
        q = N.new(kind)
        for k, v in values.items():
            setattr(q, k, v)
        return q

    def op(kind, a, b=0., c=None):
        q = node('ShaderNodeMath', operation=kind)
        for i, value in enumerate((a, b) if c is None else (a, b, c)):
            if isinstance(value, (int, float)):
                q.inputs[i].default_value = value
            else:
                L.new(value, q.inputs[i])
        return q.outputs[0]

    uv = node('ShaderNodeSeparateXYZ')
    L.new(node('ShaderNodeTexCoord').outputs['UV'], uv.inputs[0])
    x = op('ADD', op('MULTIPLY', uv.outputs[0], w), loc[0] - w / 2)  # metres, continuous across screens
    y = uv.outputs[1]
    sin, cos = node('ShaderNodeValue'), node('ShaderNodeValue')
    led_drivers.append((sin.outputs[0], cos.outputs[0]))

    def flow(scale_x, scale_y, radius, detail, offset):
        # Walking a circle through two spare noise dimensions closes the loop exactly.
        q = node('ShaderNodeTexNoise', noise_dimensions='4D')
        q.inputs['Scale'].default_value = 1
        q.inputs['Detail'].default_value = detail
        v = node('ShaderNodeCombineXYZ')
        L.new(op('ADD', op('MULTIPLY', x, scale_x), offset), v.inputs[0])
        L.new(op('MULTIPLY', sin.outputs[0], radius), v.inputs[1])
        L.new(op('MULTIPLY', cos.outputs[0], radius), v.inputs[2])
        L.new(v.outputs[0], q.inputs['Vector'])
        L.new(op('MULTIPLY', y, scale_y), q.inputs['W'])
        return q.outputs['Fac']

    broad = flow(.42, .5, .42, 1, 3.1)
    fine = flow(3.4, .22, .55, 2, 11.7)
    glow = op('MULTIPLY', op('MAXIMUM', op('SUBTRACT', broad, .33), 0.), 3.0)
    lines = op('POWER', op('MULTIPLY', op('MAXIMUM', op('SUBTRACT', fine, .42), 0.), 3.6), 2.2)
    fade = op('POWER', op('SUBTRACT', 1., op('ABSOLUTE', op('MULTIPLY', op('SUBTRACT', y, .42), 1.5))), 1.4)
    level = op('MULTIPLY', op('ADD', op('MULTIPLY', glow, .3), op('MULTIPLY', op('MULTIPLY', lines, glow), 2.6)), fade)
    ramp = node('ShaderNodeValToRGB')
    r = ramp.color_ramp.elements
    r[0].color = (.0006, .002, .009, 1)
    r[1].position, r[1].color = 1, (1, .86, .6, 1)
    for p, c in ((.2, (.002, .008, .038, 1)), (.38, (.045, .03, .05, 1)), (.56, (.72, .26, .03, 1)), (.8, (1, .6, .2, 1))):
        r.new(p).color = c
    L.new(level, ramp.inputs['Fac'])
    # cabinet seams, 0.5 m x 1 m modules
    seam = 1.
    for value, size in ((x, .75), (op('MULTIPLY', y, h), h / 5)):
        edge = op('ABSOLUTE', op('SUBTRACT', op('FRACT', op('DIVIDE', value, size)), .5))
        seam = op('MULTIPLY', seam, op('SUBTRACT', 1., op('MULTIPLY', op('GREATER_THAN', edge, .485), .45)))
    em = node('ShaderNodeEmission')
    L.new(ramp.outputs[0], em.inputs[0])
    L.new(op('MULTIPLY', seam, float(opt.get('led', .5 if VIEW == 'contact' else 3.4))), em.inputs[1])
    L.new(em.outputs[0], node('ShaderNodeOutputMaterial').inputs[0])
    o.data.materials.append(m)
    box((w + .16, .2, h + .16), (loc[0], loc[1] + .13, loc[2]), black, 0, (0, 0, rz))


led(10.5, 4.8, (0, 6.9, 5.05))
led(2.5, 4.8, (-7.2, 6.4, 5.05), .25)
led(2.5, 4.8, (7.2, 6.4, 5.05), -.25)


def drive_led(t):
    for s, c in led_drivers:
        s.default_value, c.default_value = math.sin(TAU * t), math.cos(TAU * t)


animate.append(drive_led)
animate.append(lambda t: [(setattr(a, 'default_value', .9 * math.sin(TAU * t)), setattr(b, 'default_value', .9 * math.cos(TAU * t))) for a, b in loop_dials])


# ---------- moving heads ----------
BEAM, LENS_R = 27., .13
loop_dials = []  # (sine value socket, cosine value socket)


def beam_material(color, slope, strength):
    """Light in haze: brightness follows the chord through the cone and thins as the cone widens."""
    m = bpy.data.materials.new('beam')
    m.use_nodes = True
    m.surface_render_method = 'BLENDED'
    m.use_backface_culling = True
    N, L = m.node_tree.nodes, m.node_tree.links
    N.clear()

    def op(kind, a, b=0.):
        q = N.new('ShaderNodeMath')
        q.operation = kind
        for i, value in enumerate((a, b)):
            if isinstance(value, (int, float)):
                q.inputs[i].default_value = value
            else:
                L.new(value, q.inputs[i])
        return q.outputs[0]

    coord = N.new('ShaderNodeTexCoord')
    local = N.new('ShaderNodeSeparateXYZ')
    L.new(coord.outputs['Object'], local.inputs[0])
    d = op('MULTIPLY', local.outputs[2], -1.)
    thin = op('POWER', op('DIVIDE', LENS_R, op('ADD', LENS_R, op('MULTIPLY', d, slope))), 1.15)
    fade = op('POWER', op('MAXIMUM', op('SUBTRACT', 1., op('DIVIDE', d, BEAM)), 0.), 2.)
    facing = N.new('ShaderNodeLayerWeight')
    facing.inputs['Blend'].default_value = .5
    chord = op('POWER', op('MAXIMUM', op('SUBTRACT', 1., facing.outputs['Facing']), 0.), 2.2)
    sin, cos, shift, move = N.new('ShaderNodeValue'), N.new('ShaderNodeValue'), N.new('ShaderNodeCombineXYZ'), N.new('ShaderNodeVectorMath')
    loop_dials.append((sin.outputs[0], cos.outputs[0]))
    L.new(sin.outputs[0], shift.inputs[0])
    L.new(cos.outputs[0], shift.inputs[2])
    L.new(N.new('ShaderNodeNewGeometry').outputs['Position'], move.inputs[0])
    L.new(shift.outputs[0], move.inputs[1])
    smoke = N.new('ShaderNodeTexNoise')
    smoke.inputs['Scale'].default_value, smoke.inputs['Detail'].default_value = .55, 3
    L.new(move.outputs[0], smoke.inputs['Vector'])
    density = op('ADD', .25, op('MULTIPLY', smoke.outputs['Fac'], 1.5))
    power = op('MULTIPLY', op('MULTIPLY', op('MULTIPLY', thin, fade), op('MULTIPLY', chord, density)), strength)
    em, clear, mix = N.new('ShaderNodeEmission'), N.new('ShaderNodeBsdfTransparent'), N.new('ShaderNodeAddShader')
    em.inputs['Color'].default_value = (*color, 1)
    L.new(power, em.inputs['Strength'])
    L.new(em.outputs[0], mix.inputs[0])
    L.new(clear.outputs[0], mix.inputs[1])
    L.new(mix.outputs[0], N.new('ShaderNodeOutputMaterial').inputs['Surface'])
    return m


beam_cache = {}


def beam(pivot, color, angle, strength):
    slope = math.tan(math.radians(angle) / 2)
    key = (color, angle, strength)
    if key not in beam_cache:
        me, bm = bpy.data.meshes.new('beam'), bmesh.new()
        cuts, seg = 14, 64
        rings = []
        for i in range(cuts + 1):
            z = -BEAM * (i / cuts) ** 1.6
            rings.append([bm.verts.new((math.cos(TAU * k / seg) * (LENS_R - z * slope), math.sin(TAU * k / seg) * (LENS_R - z * slope), z)) for k in range(seg)])
        for a, b in zip(rings, rings[1:]):
            for k in range(seg):
                bm.faces.new((a[k], b[k], b[(k + 1) % seg], a[(k + 1) % seg])).smooth = True
        bm.normal_update()
        bm.to_mesh(me)
        bm.free()
        me.materials.append(beam_material(color, slope, strength))
        beam_cache[key] = me
    o = link(bpy.data.objects.new('beam', beam_cache[key]))
    o.parent, o.location, o.visible_shadow = pivot, (0, 0, -.24), False


def head(loc, target, swing, color, power, angle, lens, glow, hanging=True, phase=0.):
    loc = Vector(loc)
    up = 1 if hanging else -1
    box((.36, .36, .14), loc + Vector((0, 0, .42 * up)), black, .02)
    for s in (-1, 1):
        box((.05, .16, .42), loc + Vector((s * .21, 0, .16 * up)), black, .01)
    pivot = link(bpy.data.objects.new('pivot', None))
    pivot.location, pivot.rotation_mode = loc, 'QUATERNION'
    cyl(.17, .44, (0, 0, 0), black, parent=pivot)
    cyl(.135, .02, (0, 0, -.23), lens, parent=pivot)
    data = bpy.data.lights.new('spot', 'SPOT')
    data.energy, data.color = power, color
    data.spot_size, data.spot_blend, data.shadow_soft_size = math.radians(angle), .55, .1
    data.volume_factor = 0
    spot = link(bpy.data.objects.new('spot', data))
    spot.parent, spot.location = pivot, (0, 0, -.32)
    beam(pivot, color, angle, glow * K)

    def move(t):
        a = TAU * (t + phase)
        aim = Vector(target) + Vector((swing[0] * math.sin(a), 0, swing[1] * math.sin(a + 1.1)))
        pivot.rotation_quaternion = (aim - loc).to_track_quat('-Z', 'Y')

    animate.append(move)


SOLO = VIEW == 'contact'  # the empty stage: one white spot straight down, everything else dark
BEHIND = VIEW == 'about'  # from behind the band: only the rear beams, so players and crowd stay silhouettes
P, K = float(opt.get('spot', 62000)), float(opt.get('beam', .3))
WARM, COOL, WHITE = (1, .62, .24), (.45, .62, 1), (1, .9, .76)
if SOLO:
    head((3.2, 1.2, H - .75), (3.2, 1.25, 1.4), (0, 0), WHITE, P * 1.5, 13, lens_warm, 2.6)
for i in range(0 if SOLO or BEHIND else 8):
    x = -7.7 + i * 2.2
    head((x, -.1, H - .75), (x * .45 + math.sin(i * 2.1) * 2, 2.2, 1.4), (1.5, 0), WARM if i % 2 == 0 else WHITE, P * .9, 9, lens_warm, 1.5, phase=i * .11)
for i in range(0 if SOLO else 7):
    k = i - 3
    head((k * 2.4, D - .2, H - .75), (k * 7, -24, 5.5 + abs(k)) if BEHIND else (k * 6.2, -15, 14 - abs(k) * 1.7), (5, 1.6), WARM if BEHIND and i % 2 else COOL, P * 1.25, 4.6, lens_cool, 9. if BEHIND else 2.2, phase=.5 if k < 0 else 0)
for i in range(0 if SOLO or BEHIND else 6):
    x = -7 + i * 2.8
    head((x, 4.0, 1.95), (x * 1.9, -3, 15), (3.2, 0), WARM, P * 2.1, 4.6, lens_warm, 2., hanging=False, phase=i / 6)


def area(loc, rot, color, energy, size):
    a = bpy.data.lights.new('area', 'AREA')
    a.energy, a.color, a.size, a.volume_factor = energy, color, size, 0  # lights surfaces, not the haze
    o = link(bpy.data.objects.new('area', a))
    o.location, o.rotation_euler = loc, rot


for x in (-5, 5):
    area((x, 6, 8), (-.5, 0, 0), COOL, 0 if BEHIND else 500 if SOLO else 900, 3)
if VIEW == 'work':  # a cool wash from the far side of the field so the towers and heads read
    area((-24, -30, 18), (1.0, 0, -.7), COOL, 1900, 10)
for x in (-6.5, 0, 6.5):
    area((x, -.8, 7.4), (-1.05, 0, 0), (1, .72, .42), float(opt.get('rim', 0 if BEHIND else 12 if SOLO else 300)), 2.5)


screen = bpy.data.meshes.new('screen')
screen.from_pydata([(-.037, .33, 1.61), (.037, .33, 1.61), (.037, .335, 1.76), (-.037, .335, 1.76)], [], [(0, 1, 2, 3)])
screen.materials.append(phone)


def stand(variant, x, y, z=0., rz=0., front=False, bob=.03, material=None):
    mesh, pose = variant
    o = link(bpy.data.objects.new('person', mesh), front)
    s = rnd.uniform(.94, 1.06)
    o.location, o.scale, o.rotation_euler = (x, y, z), (s, s, s), (0, 0, rz)
    if material:
        o.material_slots[0].link = 'OBJECT'
        o.material_slots[0].material = material
    if pose == 'phone' and not material:
        p = link(bpy.data.objects.new('screen', screen), front)
        p.parent = o
        bob = .008
    o.visible_shadow = bool(material) or front
    phase = rnd.random() * .25 + x * .02
    lean = rnd.uniform(.015, .04)
    if pose in ('open', 'both', 'fist', 'clap'):
        bob *= 1.5

    def move(t):
        a = TAU * (t * 8 + phase)
        o.location.z = z + bob * (.5 + .5 * math.sin(a))
        o.rotation_euler = (0, lean * math.sin(TAU * (t * 4 + phase)), rz)

    animate.append(move)


def torch(x, y, z):
    if 'torch' not in bpy.data.meshes:
        me, bm = bpy.data.meshes.new('torch'), bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=.022)
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mat('torch', (1, 1, 1), .5, 0, (.86, .92, 1), 60))
    o = link(bpy.data.objects.new('torch', bpy.data.meshes['torch']))
    o.location, o.visible_shadow = (x, y, z), False


CAM_Y = -23.5 if MOB else -21.5
UP = ('open', 'both', 'fist', 'clap')
if LAYER == 'front':
    for row, gap in ((3.5, .6), (4.5, .56), (5.6, .56)):
        x = -6.4 + rnd.random() * .4
        while x < 6.4:
            variant = rnd.choice([v for v in near if v[1] != 'phone'])
            stand(variant, x, CAM_Y + row + rnd.uniform(-.25, .25), rnd.uniform(-.12, .04), rnd.uniform(-.3, .3), True)
            x += rnd.uniform(gap - .14, gap + .2)
elif not SHOT or SHOT['crowd']:
    y, wide = -2.8, SHOT['wide'] if SHOT else 17
    while y > (SHOT['crowd'] if SHOT else CAM_Y + 1.6):
        close = y < -11 and not SHOT or VIEW == 'about' and y > -9 or VIEW == 'work' and y < -26
        x = -wide + rnd.random()
        while x < wide:
            variant = rnd.choice(near if close else far)
            if close and (variant[1] == 'phone' and y < -13 or variant[1] in UP and rnd.random() < .5):
                variant = near[rnd.choice((0, 2, 5, 8, 11, 12, 14, 17, 20))]
            if VIEW == 'about' and rnd.random() < .3:  # phone torches held up towards the stage
                torch(x + rnd.uniform(-.2, .2), y, rnd.uniform(1.75, 2.15))
            stand(variant, x + rnd.uniform(-.14, .14), y + rnd.uniform(-.25, .25), rnd.uniform(-.1, .03), rnd.uniform(-.3, .3))
            x += rnd.uniform(.52, .86)
        y -= .92

# band, backlit by the wall
if BEHIND:
    stand(next(v for v in near if v[1] == 'fist'), 0, 1.05, 1.44, math.pi, bob=.012, material=band)
    stand(near[9], -1.9, .6, 1.44, math.pi + .3, bob=.012, material=band)
    box((.34, .07, .42), (-1.9, .34, 2.42), band, .05, (0, -.5, 0))
    box((.62, .035, .045), (-2.32, .34, 2.6), band, .01, (0, .45, 0))
elif not SOLO:
    stand(near[9], 0, 1.05, 1.44, math.pi, bob=.012, material=band)
    stand(near[9], -3.2, 1.1, 1.44, math.pi - .3, bob=.012, material=band)
    stand(near[21], 3.2, 1.1, 1.44, math.pi + .3, bob=.012, material=band)
    stand(near[9], 0, 5.5, 1.38, math.pi, bob=.02, material=band)
    for x, tilt in ((-3.2, .5), (3.2, -.5)):
        box((.34, .07, .42), (x, .84, 2.42), band, .05, (0, tilt, 0))
        box((.62, .035, .045), (x + (.42 if tilt > 0 else -.42), .84, 2.6), band, .01, (0, -tilt * .9, 0))

box((160, 160, .02), (0, 0, -.02), ground)

# ---------- haze: a wide soft glow hanging behind the rig ----------
if LAYER != 'front':
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, -46, 5) if VIEW == 'about' else (0, D + 5, 7.5), rotation=(math.pi / 2, 0, 0))
    card = bpy.context.object
    card.scale, card.visible_shadow = (150 if SHOT else 62, 32, 1), False
    m = bpy.data.materials.new('haze')
    m.use_nodes = True
    N, L = m.node_tree.nodes, m.node_tree.links
    N.clear()
    grad, ramp, em = N.new('ShaderNodeTexGradient'), N.new('ShaderNodeValToRGB'), N.new('ShaderNodeEmission')
    grad.gradient_type = 'SPHERICAL'
    space = N.new('ShaderNodeMapping')
    space.inputs['Scale'].default_value = (2, 2, 2)
    L.new(N.new('ShaderNodeTexCoord').outputs['Object'], space.inputs[0])
    L.new(space.outputs[0], grad.inputs[0])
    L.new(grad.outputs['Fac'], ramp.inputs[0])
    ramp.color_ramp.interpolation = 'EASE'
    ramp.color_ramp.elements[0].color = (.0030, .0055, .0130, 1)
    ramp.color_ramp.elements[1].color = (.020, .040, .095, 1) if BEHIND else (.0075, .0150, .0360, 1)
    L.new(ramp.outputs[0], em.inputs[0])
    L.new(em.outputs[0], N.new('ShaderNodeOutputMaterial').inputs[0])
    card.data.materials.append(m)

w = bpy.data.worlds.new('night')
S.world = w
w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (.0030, .0055, .0130, 1)

# ---------- camera ----------
cd = bpy.data.cameras.new('cam')
cam = link(bpy.data.objects.new('cam', cd))
S.camera = cam
cam.location = (0, CAM_Y, 3.3) if MOB else (-2.6, CAM_Y, 3.25)
aim = Vector((0, 3, 5.6)) if MOB else Vector((-4.6, 3, 5.3))
if LAYER == 'front':
    cam.location, aim = (0, CAM_Y, 2.72), Vector((0, 0, 2.72))
if SHOT:
    cam.location, aim = SHOT['cam'], Vector(SHOT['aim'])
cam.rotation_euler = (aim - cam.location).to_track_quat('-Z', 'Y').to_euler()
cd.lens = 33 if MOB else 27
cd.dof.use_dof, cd.dof.focus_distance, cd.dof.aperture_fstop = True, 23, (.42 if LAYER == 'front' else 1.1)
if SHOT:
    cd.lens, cd.dof.focus_distance, cd.dof.aperture_fstop = SHOT['lens'], SHOT['focus'], SHOT['fstop']

# ---------- layers ----------
if LAYER == 'front':
    for o in S.objects:
        if o.type in ('MESH', 'CURVE') and not o.get('front'):
            o.hide_render = True
S.render.film_transparent = LAYER == 'front'

# ---------- render ----------
S.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in [i.identifier for i in S.render.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE_NEXT'
E = S.eevee
E.taa_render_samples = int(opt.get('s', 40))
E.use_raytracing = True
E.shadow_pool_size = '1024'
S.render.use_persistent_data = True
S.render.resolution_x, S.render.resolution_y = (720, 960) if MOB else (1920, 1080)
S.render.resolution_percentage = int(opt.get('scale', 100))
S.render.dither_intensity = 1
S.view_settings.view_transform = 'AgX'
S.view_settings.look = 'AgX - Medium High Contrast'
S.view_settings.exposure = float(opt.get('exp', .75))

if LAYER != 'front':  # lens glow around lamps and screens
    g = bpy.data.node_groups.new('grade', 'CompositorNodeTree')
    S.compositing_node_group = g
    g.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    src, glare, out = g.nodes.new('CompositorNodeRLayers'), g.nodes.new('CompositorNodeGlare'), g.nodes.new('NodeGroupOutput')
    for key, value in (('Type', 'Bloom'), ('Quality', 'High'), ('Threshold', 1.2), ('Strength', float(opt.get('bloom', .32))), ('Size', .55)):
        glare.inputs[key].default_value = value
    g.links.new(src.outputs['Image'], glare.inputs['Image'])
    g.links.new(glare.outputs['Image'], out.inputs[0])

S.render.image_settings.file_format = 'PNG'
S.render.image_settings.color_mode = 'RGBA' if LAYER == 'front' else 'RGB'
os.makedirs(opt['out'], exist_ok=True)
step = int(opt.get('step', 1))
for f in range(int(opt.get('start', 0)), int(opt.get('end', 0)) + 1, step):
    path = os.path.join(opt['out'], f'{f:04d}.png')
    if os.path.exists(path):
        continue
    for fn in animate:
        fn(f / LOOP)
    S.frame_set(f)
    began = time.time()
    S.render.filepath = path + '.part.png'
    bpy.ops.render.render(write_still=True)
    os.replace(path + '.part.png', path)
    print(f'FRAME {f} {time.time() - began:.1f}s', flush=True)
