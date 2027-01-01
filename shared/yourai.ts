// Plain words every customer sees: the AI is theirs, and so are its rules. Kept in one place so every screen says the same.
import { CONDITIONS } from './engine/grade';

/** The conditions a person has ticked. */
export const checklistOn = (grade: object | undefined): string[] => CONDITIONS.filter((c) => (grade as Record<string, unknown> | undefined)?.[c.id] !== false).map((c) => c.id);
/** Has this person chosen a checklist? Until they have, nothing is graded, listed or sent. */
export const checklistSet = (grade: object | undefined): boolean => checklistOn(grade).length > 0;
/** Can markets be marked before there is a trade idea? Reward against risk needs a stop and a target, so it is not enough by itself. */
export const scanSet = (grade: object | undefined): boolean => checklistOn(grade).some((id) => id !== 'reward');

export const YOUR_AI = 'This is your AI, not ours. You connect it with your own account, you give it your rules, and you can change or switch off any of it.';
export const YOUR_RULES = 'Nothing is graded until you choose. Tick the conditions that matter to you, and markets are marked against your list and nobody else\'s. A grade is only a count of your own ticks. It is not a tip, and it does not say a trade will win.';
export const NO_CHECKLIST = 'Your checklist is empty, so nothing is graded. Choose your own conditions under Settings, Set-up checklist.';
