// A small app with nothing but a map.
import OSLog
import UIKit

private func hear(_ wrong: String) { if !wrong.isEmpty { Logger(subsystem: "org.bloodmap", category: "app").error("the change failed: \(wrong, privacy: .public)") } }

final class Screen: UIViewController {
    private let map = BloodMapView(style: URL(string: "https://tiles.openfreemap.org/styles/liberty")!)

    override func loadView() {
        map.start = .init(center: (126.978, 37.5665), zoom: 14, pitch: ProcessInfo.processInfo.arguments.contains("--tilted") ? 60 : 0)
        for (flag, uses) in [("--gpu", true), ("--cpu", false)] where ProcessInfo.processInfo.arguments.contains(flag) { map.usesGPU = uses }
        view = map
        let sign = UIButton(configuration: .filled(), primaryAction: UIAction(title: "경복궁") { [map] _ in map.turn(bearing: 0, pitch: 60) })
        map.pin(sign, at: (126.9770, 37.5796))
        map.onOpen = { [map] in
            // An icon of the app's own, at the south gate.
            map.addImage("flag", UIImage(systemName: "flag.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: 24))!.withTintColor(.systemRed), done: hear)
            let gate: [String: Any] = ["type": "Point", "coordinates": [126.9753, 37.56]]
            map.change(["do": "add_source", "source": "gate", "value": ["type": "geojson", "data": gate] as [String: Any]], done: hear)
            let layout = ["icon-image": "flag", "icon-anchor": "bottom-left"]
            map.change(["do": "add_layer", "value": ["id": "gate", "type": "symbol", "source": "gate", "layout": layout] as [String: Any]], done: hear)
        }
        // A style that comes with the app, shown after the other.
        if ProcessInfo.processInfo.arguments.contains("--own") {
            DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [map] in
                map.onOpen = { [map] in
                    let kite = UIGraphicsImageRenderer(size: CGSize(width: 100, height: 100)).image { c in
                        UIColor.orange.setFill()
                        for (x, y) in [(50, 0), (100, 50), (50, 100), (0, 50)] { x == 50 && y == 0 ? c.cgContext.move(to: CGPoint(x: x, y: y)) : c.cgContext.addLine(to: CGPoint(x: x, y: y)) }
                        c.cgContext.fillPath()
                    }
                    map.show("kite", kite.cgImage!, done: hear)
                }
                map.setStyle(Bundle.main.url(forResource: "style", withExtension: "json")!)
                map.fit(.init(west: 126.958, south: 37.5512, east: 127.0098, north: 37.5957), padding: 30, seconds: 1)
            }
        }
        let keys = UIStackView(arrangedSubviews: [key("plus") { $0.zoom(by: 1) }, key("minus") { $0.zoom(by: -1) }, key("location.north") { $0.turn(bearing: 0, pitch: 0) }, key("cube") { $0.turn(bearing: 0, pitch: $0.pitch > 1 ? 0 : 60) }])
        keys.axis = .vertical
        keys.backgroundColor = UIColor.white.withAlphaComponent(0.9)
        keys.layer.cornerRadius = 8
        keys.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(keys)
        NSLayoutConstraint.activate([keys.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 8), keys.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -12)])
    }

    private func key(_ symbol: String, _ does: @escaping (BloodMapView) -> Void) -> UIButton {
        let b = UIButton(type: .system, primaryAction: UIAction(image: UIImage(systemName: symbol)) { [map] _ in does(map) })
        b.widthAnchor.constraint(equalToConstant: 42).isActive = true
        b.heightAnchor.constraint(equalToConstant: 42).isActive = true
        return b
    }
}

final class App: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ app: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        window = UIWindow(frame: UIScreen.main.bounds)
        window?.rootViewController = Screen()
        window?.makeKeyAndVisible()
        return true
    }
}

UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(App.self))
