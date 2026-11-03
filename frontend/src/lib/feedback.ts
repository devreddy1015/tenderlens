/** Opens the feedback dialog the layout owns, from any page (e.g. "report a wrong record"). */
export const FEEDBACK_EVENT = "tenderlens:feedback";

export function openFeedback(): void {
  window.dispatchEvent(new Event(FEEDBACK_EVENT));
}
