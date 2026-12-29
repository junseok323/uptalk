import UIKit
import UniformTypeIdentifiers

// 다른 앱의 '공유' 목록에서 큐엠톡을 고르면 뜨는 작은 창 (안드로이드 QmSharePlugin.java 의 handle 과 같은 일).
// 받은 사진·파일·글을 앱 그룹 폴더에 복사해 두고 큐엠톡을 연다. 보낼 방은 큐엠톡 화면(share.jsx)에서 고른다.
// 폴더 모양: <앱 그룹>/share/<아이디>/ 0_이름, 1_이름, ..., share.json (다 복사한 뒤 마지막에 쓴다)
@objc(ShareViewController)
class ShareViewController: UIViewController {
    private let label = UILabel()
    private let spinner = UIActivityIndicatorView(style: .large)
    private let button = UIButton(type: .system)

    private var collector: ShareCollector?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        label.text = "큐엠톡으로 가져가는 중이에요"
        label.numberOfLines = 0
        label.textAlignment = .center
        label.font = .preferredFont(forTextStyle: .body)
        button.setTitle("닫기", for: .normal)
        button.addTarget(self, action: #selector(close), for: .touchUpInside)
        let stack = UIStackView(arrangedSubviews: [spinner, label, button])
        stack.axis = .vertical
        stack.spacing = 20
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            stack.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 32),
            stack.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -32)
        ])
        spinner.startAnimating()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if collector != nil { return }
        let c = ShareCollector()
        collector = c
        let items = (extensionContext?.inputItems ?? []).compactMap { $0 as? NSExtensionItem }
        c.collect(items) { [weak self] problem in
            if let problem = problem { self?.stop(problem) } else { self?.openApp() }
        }
    }

    @objc private func close() {
        extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
    }

    private func stop(_ message: String) {
        spinner.stopAnimating()
        label.text = message
    }

    /// 큐엠톡 열기. 못 열어도 받은 것은 남아 있어서 큐엠톡을 직접 열면 방 고르기가 뜬다
    private func openApp() {
        guard let url = URL(string: "qmtalk://share") else { return }
        var r: UIResponder? = self
        while let cur = r {
            if let app = cur as? UIApplication {
                app.open(url, options: [:]) { ok in
                    if ok { self.close() } else { self.askOpen() }
                }
                return
            }
            r = cur.next
        }
        askOpen()
    }

    private func askOpen() {
        stop("받아 두었어요. 큐엠톡을 열면 보낼 방을 고를 수 있어요.")
    }
}

/// 받은 것을 앱 그룹 폴더에 모은다. 파일은 여러 스레드에서 오므로 화면 클래스와 떼어 놓고, 상태는 queue 에서만 바꾼다
final class ShareCollector {
    private let appGroup = "group.com.qm.uptalk"
    private let maxFiles = 20
    private let queue = DispatchQueue(label: "qm.share")
    private var files: [Int: [String: String]] = [:]
    private var texts: [Int: String] = [:]
    private var failed = 0
    private var dir: URL?
    private var done: (String?) -> Void = { _ in }

    private func end(_ problem: String?) {
        let done = self.done
        DispatchQueue.main.async { done(problem) }
    }

    /// done(nil) 이면 다 모은 것, 글이 있으면 못 한 까닭 (메인 스레드에서 부른다)
    func collect(_ items: [NSExtensionItem], done: @escaping (String?) -> Void) {
        self.done = done
        let fm = FileManager.default
        guard let root = fm.containerURL(forSecurityApplicationGroupIdentifier: appGroup) else {
            end("큐엠톡에 넘기지 못했어요. 큐엠톡을 최신 버전으로 업데이트해 주세요.")
            return
        }
        let d = root.appendingPathComponent("share", isDirectory: true).appendingPathComponent(UUID().uuidString, isDirectory: true)
        do { try fm.createDirectory(at: d, withIntermediateDirectories: true) } catch {
            end("저장 공간이 모자라서 넘기지 못했어요.")
            return
        }
        dir = d

        let providers = items.flatMap { $0.attachments ?? [] }
        let caption = items.compactMap { $0.attributedContentText?.string }.first { !$0.isEmpty }
        let group = DispatchGroup()
        var fileCount = 0
        for (i, p) in providers.enumerated() {
            if let type = fileType(p) {
                if fileCount >= maxFiles { continue }
                fileCount += 1
                loadFile(p, type: type, index: i, group: group)
            } else if p.canLoadObject(ofClass: URL.self) {
                group.enter()
                _ = p.loadObject(ofClass: URL.self) { url, _ in
                    self.queue.async {
                        if let url = url { self.texts[i] = url.absoluteString } else { self.failed += 1 }
                        group.leave()
                    }
                }
            } else if p.canLoadObject(ofClass: String.self) {
                group.enter()
                _ = p.loadObject(ofClass: String.self) { s, _ in
                    self.queue.async {
                        if let s = s { self.texts[i] = s } else { self.failed += 1 }
                        group.leave()
                    }
                }
            }
        }
        group.notify(queue: queue) { self.finish(caption: caption) }
    }

    /// 파일로 받을 것이면 그 형식. 글이나 웹 주소면 nil
    private func fileType(_ p: NSItemProvider) -> String? {
        let ids = p.registeredTypeIdentifiers
        let isFile = ids.contains(UTType.fileURL.identifier)
        // 사진은 어디서나 열리는 JPEG 가 있으면 그걸로
        if ids.contains(UTType.jpeg.identifier) { return UTType.jpeg.identifier }
        let data = ids.first { id in
            guard let t = UTType(id), t.conforms(to: .data) || t.conforms(to: .package) else { return false }
            return !t.conforms(to: .url) && (isFile || !(t.conforms(to: .text)))
        }
        return data ?? (isFile ? UTType.fileURL.identifier : (ids.contains(UTType.image.identifier) ? UTType.image.identifier : nil))
    }

    private func loadFile(_ p: NSItemProvider, type: String, index: Int, group: DispatchGroup) {
        group.enter()
        let name = p.suggestedName
        let viaItem = {
            // 파일로 꺼낼 수 없는 앱: 주소, 데이터, 그림 중 주는 대로 받는다
            p.loadItem(forTypeIdentifier: type, options: nil) { item, _ in
                var ok = false
                if let u = item as? URL, u.isFileURL { ok = self.keep(u, name: name, type: type, index: index) }
                else if let d = item as? Data { ok = self.keep(d, name: name, type: type, index: index) }
                else if let im = item as? UIImage, let d = im.jpegData(compressionQuality: 0.9) {
                    ok = self.keep(d, name: name, type: UTType.jpeg.identifier, index: index)
                }
                self.queue.async {
                    if !ok { self.failed += 1 }
                    group.leave()
                }
            }
        }
        if type == UTType.fileURL.identifier || type == UTType.image.identifier { viaItem(); return }
        // 받은 임시 파일은 이 블록이 끝나면 지워지므로 안에서 바로 복사한다
        _ = p.loadFileRepresentation(forTypeIdentifier: type) { url, _ in
            if let url = url, self.keep(url, name: name, type: type, index: index) { group.leave() } else { viaItem() }
        }
    }

    private func fileName(_ name: String?, original: String?, type: UTType?) -> String {
        var n = name ?? original ?? "파일"
        let ext = original.map { ($0 as NSString).pathExtension } ?? ""
        let want = ext.isEmpty ? (type?.preferredFilenameExtension ?? "") : ext
        if !want.isEmpty && (n as NSString).pathExtension.lowercased() != want.lowercased() { n += "." + want }
        return n.components(separatedBy: CharacterSet(charactersIn: "\\/:*?\"<>|\n")).joined(separator: "_")
    }

    private func add(_ out: URL, name: String, type: UTType?, index: Int) {
        let mime = UTType(filenameExtension: (name as NSString).pathExtension)?.preferredMIMEType ?? type?.preferredMIMEType ?? "application/octet-stream"
        queue.sync { files[index] = ["file": out.lastPathComponent, "name": name, "type": mime] }
    }

    private func keep(_ url: URL, name: String?, type: String, index: Int) -> Bool {
        guard let dir = dir else { return false }
        let t = UTType(type)
        let n = fileName(name, original: url.lastPathComponent, type: t)
        let out = dir.appendingPathComponent(String(index) + "_" + String(n.suffix(80)))
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir), !isDir.boolValue else { return false }
        do { try FileManager.default.copyItem(at: url, to: out) } catch { return false }
        add(out, name: n, type: t, index: index)
        return true
    }

    private func keep(_ data: Data, name: String?, type: String, index: Int) -> Bool {
        guard let dir = dir else { return false }
        var t = UTType(type)
        if t == .image { t = data.starts(with: [0x89, 0x50, 0x4E, 0x47]) ? .png : .jpeg }
        let n = fileName(name, original: nil, type: t)
        let out = dir.appendingPathComponent(String(index) + "_" + String(n.suffix(80)))
        do { try data.write(to: out) } catch { return false }
        add(out, name: n, type: t, index: index)
        return true
    }

    // MARK: 큐엠톡으로 넘기기

    private func finish(caption: String?) {
        // 같은 글이나 주소가 두 번 오는 앱이 있어서 겹치는 것은 뺀다
        var parts: [String] = []
        for i in texts.keys.sorted() {
            let s = (texts[i] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if s.isEmpty || parts.contains(where: { $0.contains(s) }) { continue }
            parts.removeAll { s.contains($0) }
            parts.append(s)
        }
        // 사파리·지도는 제목을 따로 준다: 주소 위에 붙인다
        if files.isEmpty, let c = caption?.trimmingCharacters(in: .whitespacesAndNewlines), !c.isEmpty,
           !parts.contains(where: { $0.contains(c) }) {
            parts.removeAll { c.contains($0) }
            parts.insert(c, at: 0)
        }
        let list = files.keys.sorted().compactMap { files[$0] }
        let text = parts.joined(separator: "\n")
        let lost = failed
        guard let dir = dir, !list.isEmpty || !text.isEmpty else {
            if let dir = dir { try? FileManager.default.removeItem(at: dir) }
            end("이 항목은 큐엠톡으로 가져올 수 없어요. 파일로 저장한 뒤 큐엠톡에서 붙여 주세요.")
            return
        }
        do {
            let json = try JSONSerialization.data(withJSONObject: ["text": text, "files": list, "failed": lost] as [String: Any])
            try json.write(to: dir.appendingPathComponent("share.json"), options: .atomic)
        } catch {
            end("저장 공간이 모자라서 넘기지 못했어요.")
            return
        }
        end(nil)
    }
}
