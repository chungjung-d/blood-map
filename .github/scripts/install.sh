#!/bin/sh
# Adds this commit to an empty project and uses it there. A fetched package may do less than the same
# files in their own workspace, so `blood check` here does not tell whether others can build it.
set -eu
repo=$(git rev-parse --show-toplevel)
app=$(mktemp -d)
cd "$app"
mkdir src
printf 'Package {\n    name: "app"\n    version: "0.1.0"\n    entry: "app.main"\n}\n' > package.blood
cat > src/main.blood <<'BLOOD'
namespace app

pub fn main() -> u8 {
    provide { std.sys.Host, std.tasks.PoolTasks } {
        provide { bloodmap.soft.Cpu, bloodmap.host.Files.Local } {
            let style = bloodmap.style.read(std.bytes.of_str(r##"{"version":8,"sources":{},"layers":[{"id":"paper","type":"background","paint":{"background-color":"#c4162c"}}]}"##)) catch { _ => return 1 }
            let engine = bloodmap.host.Engine.around("", move style)
            let frame = engine.render(bloodmap.scene.Camera { lng: 126.978, lat: 37.5665, zoom: 9.0, width: 64, height: 64, scale: 1.0 })
            if frame.px[0] == 0xff2c16c4 { 0 } else { 2 }
        }
    }
}
BLOOD
blood pkg add "file://$repo" --rev "$(git -C "$repo" rev-parse HEAD)" --name bloodmap --caps Fs,Scheduler
blood check
blood run
echo "It installs, and it draws."
