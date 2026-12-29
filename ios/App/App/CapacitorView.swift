import SwiftUI
import Capacitor
import Photos
import UserNotifications

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        QmBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

// 앱 안에 둔 플러그인을 여기서 등록한다 (npm 플러그인은 자동 등록)
class QmBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(QmPhotoPlugin())
        bridge?.registerPluginInstance(QmShareInPlugin())
        bridge?.registerPluginInstance(QmPushPlugin())
    }
}

// 현장 사진을 사진 보관함의 앨범에 저장 (안드로이드 QmPhotoPlugin.java 와 같은 API)
// save({ data: base64, name, album, mime }) -> { ok, error }
@objc(QmPhotoPlugin)
public class QmPhotoPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "QmPhotoPlugin"
    public let jsName = "QmPhoto"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise)
    ]

    @objc func save(_ call: CAPPluginCall) {
        guard let b64 = call.getString("data"), let data = Data(base64Encoded: b64, options: .ignoreUnknownCharacters) else {
            call.resolve(["ok": false, "error": "사진 데이터가 없어요"])
            return
        }
        let album = call.getString("album") ?? "큐엠톡"
        let name = call.getString("name") ?? "photo.jpg"
        PHPhotoLibrary.requestAuthorization(for: .readWrite) { status in
            switch status {
            case .authorized, .limited:
                self.write(data, name: name, album: album, call: call)
            default:
                // 전체 접근을 거절해도 '추가만' 허용이면 앨범 없이 저장한다
                PHPhotoLibrary.requestAuthorization(for: .addOnly) { add in
                    if add == .authorized {
                        self.write(data, name: name, album: nil, call: call)
                    } else {
                        call.resolve(["ok": false, "error": "사진 저장 권한이 없어요. 설정 > 큐엠톡 > 사진에서 허용해 주세요"])
                    }
                }
            }
        }
    }

    private func write(_ data: Data, name: String, album: String?, call: CAPPluginCall) {
        var collection: PHAssetCollection?
        if let album = album {
            let opts = PHFetchOptions()
            opts.predicate = NSPredicate(format: "title = %@", album)
            collection = PHAssetCollection.fetchAssetCollections(with: .album, subtype: .albumRegular, options: opts).firstObject
        }
        PHPhotoLibrary.shared().performChanges({
            let res = PHAssetResourceCreationOptions()
            res.originalFilename = name
            let req = PHAssetCreationRequest.forAsset()
            req.addResource(with: .photo, data: data, options: res)
            guard let album = album, let ph = req.placeholderForCreatedAsset else { return }
            if let col = collection {
                PHAssetCollectionChangeRequest(for: col)?.addAssets([ph] as NSArray)
            } else {
                PHAssetCollectionChangeRequest.creationRequestForAssetCollection(withTitle: album).addAssets([ph] as NSArray)
            }
        }) { ok, err in
            if ok {
                call.resolve(["ok": true])
            } else if album != nil {
                self.write(data, name: name, album: nil, call: call) // 앨범 쪽이 막히면 보관함에만 저장
            } else {
                call.resolve(["ok": false, "error": err?.localizedDescription ?? "저장하지 못했어요"])
            }
        }
    }
}

// 다른 앱에서 '공유 → 큐엠톡' 으로 받은 것 가져가기 (ShareExtension/ShareViewController.swift 가 앱 그룹 폴더에 둔 것).
// take() -> { share: { text, files: [{ path, name, type }], failed } }. 한 번 가져가면 비워지고, 없으면 {}
@objc(QmShareInPlugin)
public class QmShareInPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "QmShareInPlugin"
    public let jsName = "QmShareIn"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "take", returnType: CAPPluginReturnPromise)
    ]
    private let queue = DispatchQueue(label: "qm.sharein")

    @objc func take(_ call: CAPPluginCall) {
        queue.async { call.resolve(self.takeNewest()) }
    }

    private func takeNewest() -> [String: Any] {
        let fm = FileManager.default
        guard let root = fm.containerURL(forSecurityApplicationGroupIdentifier: "group.com.qm.uptalk")?.appendingPathComponent("share", isDirectory: true),
              let dirs = try? fm.contentsOfDirectory(at: root, includingPropertiesForKeys: [.contentModificationDateKey]) else { return [:] }
        func age(_ u: URL) -> TimeInterval {
            let d = (try? u.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate
            return d.map { -$0.timeIntervalSinceNow } ?? .infinity
        }
        // 복사가 끝난 것(share.json 이 있음) 중 가장 새것만 쓴다. 아직 복사 중인 폴더는 하루가 지나기 전에는 건드리지 않는다
        let ready = dirs.filter { fm.fileExists(atPath: $0.appendingPathComponent("share.json").path) }.sorted { age($0) < age($1) }
        defer {
            for d in ready { try? fm.removeItem(at: d) }
            for d in dirs where age(d) > 86400 { try? fm.removeItem(at: d) }
        }
        guard let src = ready.first, age(src) < 86400,
              let data = try? Data(contentsOf: src.appendingPathComponent("share.json")),
              let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return [:] }

        // 화면이 읽을 수 있게 앱 캐시로 옮긴다 (지난번 것은 지운다)
        let out = fm.temporaryDirectory.appendingPathComponent("shared", isDirectory: true)
        try? fm.removeItem(at: out)
        try? fm.createDirectory(at: out, withIntermediateDirectories: true)
        var failed = json["failed"] as? Int ?? 0
        var files: [[String: Any]] = []
        for f in json["files"] as? [[String: Any]] ?? [] {
            guard let file = f["file"] as? String, var name = f["name"] as? String, var type = f["type"] as? String else { continue }
            let from = src.appendingPathComponent(file)
            var to = out.appendingPathComponent(file)
            // 아이폰 사진(HEIC)은 윈도우와 안드로이드에서 안 열려서 JPEG 로 바꾼다
            if type == "image/heic" || type == "image/heif", let im = UIImage(contentsOfFile: from.path), let jpg = im.jpegData(compressionQuality: 0.9) {
                name = (name as NSString).deletingPathExtension + ".jpg"
                type = "image/jpeg"
                to = to.deletingPathExtension().appendingPathExtension("jpg")
                do { try jpg.write(to: to) } catch { failed += 1; continue }
            } else {
                do { try fm.moveItem(at: from, to: to) } catch { failed += 1; continue }
            }
            files.append(["path": to.path, "name": name, "type": type])
        }
        let text = json["text"] as? String ?? ""
        if files.isEmpty && text.isEmpty { return [:] }
        return ["share": ["text": text, "files": files, "failed": failed] as [String: Any]]
    }
}

// 앱을 꺼 두어도 오는 채팅 알림(APNs)과 앱 아이콘 숫자. 보내는 쪽은 supabase/functions/push
// register() -> { token } · setBadge({ count }) · clear({ roomId }) 그 방 알림 지우기 · setBackground({ r, g, b }) · 'tap' { roomId } 알림을 눌렀을 때
@objc(QmPushPlugin)
public class QmPushPlugin: CAPPlugin, CAPBridgedPlugin, NotificationHandlerProtocol {
    public let identifier = "QmPushPlugin"
    public let jsName = "QmPush"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "register", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setBadge", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setBackground", returnType: CAPPluginReturnPromise)
    ]
    static var launchTap: [AnyHashable: Any]?
    private var waiting: [CAPPluginCall] = [] // 메인 스레드에서만 만진다

    override public func load() {
        bridge?.notificationRouter.pushNotificationHandler = self
        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(registered(_:)), name: .capacitorDidRegisterForRemoteNotifications, object: nil)
        nc.addObserver(self, selector: #selector(failed(_:)), name: .capacitorDidFailToRegisterForRemoteNotifications, object: nil)
        if let info = QmPushPlugin.launchTap {
            QmPushPlugin.launchTap = nil
            tap(info)
        }
    }

    @objc func register(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.waiting.append(call)
            UIApplication.shared.registerForRemoteNotifications()
        }
    }

    @objc private func registered(_ n: Notification) {
        guard let data = n.object as? Data else { return }
        let token = data.map { String(format: "%02x", $0) }.joined()
        DispatchQueue.main.async {
            self.waiting.forEach { $0.resolve(["token": token]) }
            self.waiting = []
        }
    }

    @objc private func failed(_ n: Notification) {
        let why = (n.object as? Error)?.localizedDescription ?? "푸시 주소를 받지 못했어요"
        DispatchQueue.main.async {
            self.waiting.forEach { $0.reject(why) }
            self.waiting = []
        }
    }

    @objc func setBadge(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().setBadgeCount(max(0, call.getInt("count") ?? 0)) { _ in call.resolve() }
    }

    @objc func clear(_ call: CAPPluginCall) {
        guard let room = call.getString("roomId") else { call.resolve(); return }
        let center = UNUserNotificationCenter.current()
        center.getDeliveredNotifications { list in
            let ids = list.map { $0.request }.filter { $0.content.threadIdentifier == room }.map { $0.identifier }
            center.removeDeliveredNotifications(withIdentifiers: ids)
            call.resolve()
        }
    }

    // 키보드 위쪽 틈으로 비치는 바탕을 앱 화면 색으로 (안 하면 어두운 화면에서도 하얗게 보인다). r, g, b 는 0~255
    @objc func setBackground(_ call: CAPPluginCall) {
        let c = ["r", "g", "b"].map { CGFloat(call.getInt($0) ?? 0) / 255 }
        DispatchQueue.main.async {
            self.bridge?.viewController?.view.window?.rootViewController?.view.backgroundColor = UIColor(red: c[0], green: c[1], blue: c[2], alpha: 1)
            call.resolve()
        }
    }

    private func tap(_ info: [AnyHashable: Any]) {
        guard let room = info["roomId"] as? String else { return }
        notifyListeners("tap", data: ["roomId": room], retainUntilConsumed: true)
    }

    // 앱을 보고 있을 때 온 푸시는 띄우지 않는다. 보고 있는 방인지 아는 화면(platform.js notify)이 대신 알린다
    public func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions { [] }

    public func didReceive(response: UNNotificationResponse) { tap(response.notification.request.content.userInfo) }
}
