// 화면 하나가 그리다 오류를 내도 게임 전체가 하얗게 멈추지 않게 받는다.
// 오류는 기기 안에 남기고(platform/errors), 홈으로 돌아갈 길과 의견 보내기를 보인다. 세이브는 건드리지 않는다.
import { Component, type ReactNode } from 'react';
import { recordError } from '@/platform/errors';

interface Props { children: ReactNode; onHome: () => void; resetKey: string }
interface State { failed: boolean; key: string }

export default class ScreenGuard extends Component<Props, State> {
  state: State = { failed: false, key: this.props.resetKey };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  // 다른 화면으로 옮기면 다시 그려 본다
  static getDerivedStateFromProps(p: Props, s: State): Partial<State> | null {
    return p.resetKey !== s.key ? { failed: false, key: p.resetKey } : null;
  }

  componentDidCatch(error: unknown) {
    recordError(error, 'react');
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="panel screen-error" role="alert">
        <h2>이 화면을 그리지 못했습니다</h2>
        <p className="hint">게임은 저장되어 있습니다. 홈으로 돌아가 다시 열어 보세요. 되풀이되면 메뉴의 &apos;의견·버그 보내기&apos;로 알려 주시면 오류 기록이 함께 붙습니다.</p>
        <div className="row">
          <button type="button" className="btn primary" onClick={this.props.onHome}>홈으로</button>
        </div>
      </div>
    );
  }
}
