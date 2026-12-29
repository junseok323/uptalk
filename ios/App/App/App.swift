import SwiftUI
import Capacitor

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    var body: some Scene {
        WindowGroup {
            CapacitorView()
                // 노치·홈 막대 자리는 화면이 알아서 비우고(.container), 키보드가 올라오면 화면을 그 위까지로 줄인다.
                // 그냥 ignoresSafeArea() 로 두면 키보드 자리도 무시해서 채팅 입력칸이 키보드 뒤에 숨는다
                .ignoresSafeArea(.container)
                .onOpenURL { url in
                    SceneDelegateProxy.shared.handle(openURL: url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    SceneDelegateProxy.shared.handle(userActivity: activity)
                }
        }
    }
}
