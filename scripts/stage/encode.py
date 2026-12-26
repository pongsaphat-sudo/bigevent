"""Encode a rendered PNG sequence as a web MP4 with Blender's own FFmpeg.
blender -b --factory-startup -P scripts/stage/encode.py -- in=DIR out=/full/path/FILE.mp4 crf=24 [w=1920 h=1080] [count=240] [fps=30]"""
import bpy, os, sys
opt = dict(a.split('=', 1) for a in sys.argv[sys.argv.index('--') + 1:])
src, out, count = opt['in'], opt['out'], int(opt.get('count', 240))
S = bpy.context.scene
files = [f'{i:04d}.png' for i in range(count)]
missing = [f for f in files if not os.path.exists(os.path.join(src, f))]
if missing:
    sys.exit(f'missing {len(missing)} frames, first {missing[0]}')
S.view_settings.view_transform, S.view_settings.look = 'Standard', 'None'
S.sequencer_colorspace_settings.name = 'sRGB'
ed = S.sequence_editor_create()
strips = ed.strips if hasattr(ed, 'strips') else ed.sequences
st = strips.new_image('loop', os.path.join(src, files[0]), 1, 1)
for f in files[1:]:
    st.elements.append(f)
st.frame_final_duration = count
S.frame_start, S.frame_end = 1, count
S.render.fps = int(opt.get('fps', 30))
S.render.resolution_x, S.render.resolution_y = int(opt.get('w', 1920)), int(opt.get('h', 1080))
S.render.resolution_percentage = 100
im = S.render.image_settings
if hasattr(im, 'media_type'):
    im.media_type = 'VIDEO'
im.file_format = 'FFMPEG'
F = S.render.ffmpeg
F.format, F.codec, F.audio_codec = 'MPEG4', 'H264', 'NONE'
F.constant_rate_factor = 'CUSTOM' if 'CUSTOM' in F.bl_rna.properties['constant_rate_factor'].enum_items.keys() else opt.get('preset', 'MEDIUM')
if hasattr(F, 'custom_constant_rate_factor'):
    F.custom_constant_rate_factor = int(opt.get('crf', 24))
F.ffmpeg_preset, F.gopsize = 'BEST', S.render.fps * 2
S.render.filepath, S.render.use_file_extension = out, False
bpy.ops.render.render(animation=True)


def index_first(path):
    """Move the MP4 index in front of the pictures, so a browser can start playing before it has the whole file."""
    import struct
    data, at, parts = open(path, 'rb').read(), 0, []
    while at < len(data):
        size, kind = struct.unpack('>I4s', data[at:at + 8])
        size = struct.unpack('>Q', data[at + 8:at + 16])[0] if size == 1 else size
        parts.append((kind, data[at:at + size]))
        at += size
    order = [k for k, _ in parts]
    if order.index(b'moov') < order.index(b'mdat'):
        return
    moov = bytearray(dict(parts)[b'moov'])

    def shift(start, end):
        while start < end - 8:
            size, kind = struct.unpack('>I4s', moov[start:start + 8])
            if kind in (b'trak', b'mdia', b'minf', b'stbl'):
                shift(start + 8, start + size)
            elif kind in (b'stco', b'co64'):
                form, width = ('>I', 4) if kind == b'stco' else ('>Q', 8)
                for i in range(struct.unpack('>I', moov[start + 12:start + 16])[0]):
                    spot = start + 16 + i * width
                    moov[spot:spot + width] = struct.pack(form, struct.unpack(form, moov[spot:spot + width])[0] + len(moov))
            start += size

    shift(8, len(moov))
    rest = [body for kind, body in parts if kind not in (b'ftyp', b'moov')]
    open(path, 'wb').write(dict(parts)[b'ftyp'] + bytes(moov) + b''.join(rest))


index_first(out)
