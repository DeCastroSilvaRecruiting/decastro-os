# Headless runs, no Blender window:
#   blender -b world.blend -P blender/render_cli.py -- --export --render --publish
#   blender -b world.blend -P blender/render_cli.py -- --render --slot title.png
#   blender -b -P blender/render_cli.py -- --franschhoek --export --render --publish   (build the estate from scratch)
# Uses the installed "De Castro OS Bridge" add-on and its preferences (project folder or token).
import sys

import addon_utils
import bpy

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
mod = None
for name in ("bl_ext.user_default.decastro_bridge", "decastro_bridge"):
    try:
        addon_utils.enable(name, default_set=True)
        mod = sys.modules.get(name)
        if mod:
            break
    except Exception:
        pass
if not mod:
    sys.exit("Install and enable the De Castro OS Bridge add-on first")

files = []
if "--setup" in argv:
    mod.setup_scene()
if "--franschhoek" in argv:
    from importlib import import_module
    import_module(mod.__name__ + ".franschhoek").build()
if "--export" in argv:
    files += mod.export_models()
if "--render" in argv:
    slot = argv[argv.index("--slot") + 1] if "--slot" in argv else None
    files += mod.render_art(only=slot)
if "--publish" in argv:
    mod.publish(files, "art: Blender batch")
print("Done:", files)
