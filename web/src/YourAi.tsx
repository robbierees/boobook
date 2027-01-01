// What a person sees before they have chosen their own checklist: that it is theirs to choose, and where.
import { YOUR_AI, YOUR_RULES, checklistSet } from '../../shared/yourai';
import { openSettings, useStore } from './store';

export function EmptyChecklist({ small = false, ai = false }: { small?: boolean; /** where the AI is the subject, say whose it is as well */ ai?: boolean }) {
  const one = useStore((s) => checklistSet(s.settings.grade)); // only reward against risk is ticked
  return (
    <div className="your-rules">
      <b>{one ? 'Tick one more condition' : 'Your checklist is empty'}</b>
      {ai && <div>{YOUR_AI}</div>}
      {one ? <div>Reward against risk needs a stop and a target first, so markets cannot be marked by it alone.</div> : small ? <div>Nothing is graded until you choose your own conditions.</div> : <div>{YOUR_RULES}</div>}
      <div><button className="primary" onClick={() => openSettings('Set-up checklist')}>Choose my conditions</button></div>
    </div>
  );
}
