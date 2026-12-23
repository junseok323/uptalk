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
