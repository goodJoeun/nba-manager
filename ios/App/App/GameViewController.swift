import Capacitor
import UIKit

// 게임 화면. 아이폰은 세로로 고정하고, 경기 화면만 눕혀 볼 수 있다 (경기가 열리면 웹 화면이 푼다: PhonePlugin portrait)
class GameViewController: CAPBridgeViewController {

    private var portraitHeld = true

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(PhonePlugin())
    }

    // 풀었을 때 눕힐 수 있는 방향은 Info.plist의 UISupportedInterfaceOrientations다
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        portraitHeld ? .portrait : super.supportedInterfaceOrientations
    }

    func holdPortrait(_ on: Bool) {
        guard on != portraitHeld else { return }
        portraitHeld = on
        setNeedsUpdateOfSupportedInterfaceOrientations()
    }
}
