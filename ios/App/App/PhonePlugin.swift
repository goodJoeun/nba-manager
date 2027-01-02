import AVFoundation
import Capacitor
import UIKit

// 웹 화면이 스스로 알 수 없는 아이폰의 일 (src/platform/index.ts가 부른다). 안드로이드의 짝: PhonePlugin.java
@objc(PhonePlugin)
public class PhonePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PhonePlugin"
    public let jsName = "Phone"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "musicPlaying", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "portrait", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "awake", returnType: CAPPluginReturnPromise)
    ]

    // 지금 다른 앱의 음악이 나오고 있는가
    @objc func musicPlaying(_ call: CAPPluginCall) {
        call.resolve(["playing": AVAudioSession.sharedInstance().isOtherAudioPlaying])
    }

    // 세로로 고정하거나(on) 기기의 회전 설정에 맡긴다
    @objc func portrait(_ call: CAPPluginCall) {
        let on = call.getBool("on", true)
        DispatchQueue.main.async { [weak self] in
            (self?.bridge?.viewController as? GameViewController)?.holdPortrait(on)
            call.resolve()
        }
    }

    // 경기를 보는 동안 화면이 꺼지지 않게 한다. 웹 화면의 Screen Wake Lock이 되지 않을 때 쓴다
    @objc func awake(_ call: CAPPluginCall) {
        let on = call.getBool("on", false)
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = on
            call.resolve()
        }
    }
}
