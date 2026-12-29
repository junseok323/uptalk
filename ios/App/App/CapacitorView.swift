import SwiftUI
import Capacitor
import Photos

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
