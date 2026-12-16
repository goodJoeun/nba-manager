// 불러오기·저장의 결과 창: 팩이나 세이브를 불러온 결과, 검증에서 걸린 곳들을 줄마다 보인다
import { ModalBox } from '@/components/shared/ui';

export default function ReportBox({ report, onClose }: { report: { title: string; lines: string[]; good?: boolean }; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <ModalBox className="modal report-modal" labelledBy="report-title" role={report.good ? 'dialog' : 'alertdialog'} onClose={onClose}>
        <h2 id="report-title" className={report.good ? 'good' : 'bad'}>{report.title}</h2>
        {report.lines.length > 0 && <ul className="report-lines">{report.lines.map((x, i) => <li key={i}>{x}</li>)}</ul>}
        <div className="modal-acts"><button className="btn primary" autoFocus onClick={onClose}>확인</button></div>
      </ModalBox>
    </div>
  );
}
