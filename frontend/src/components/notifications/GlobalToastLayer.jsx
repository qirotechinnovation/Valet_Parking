import { useEffect } from "react";

const TOAST_SELECTOR = [
  ".infra-alert", ".ar-alert-error", ".ar-alert-ok",
  ".staff-success-message", ".staff-error-message",
  ".parking-success-message", ".parking-error-message",
  ".retrievals-message", ".incident-alert", ".customer-alert",
  ".valet-alert", ".reception-global-error", ".reception-global-success",
  ".reception-notification-strip", ".page-error", ".page-success",
  ".key-alert-error", ".key-alert-success", ".reports-error",
  ".reports-revenue-error", ".reports-vehicle-pdf-status",
  ".revenue-error", ".vr-error", ".manager-report-message", ".customer-payments-error",
  ".sessions-error", ".details-edit-message", ".inspection-photo-error",
  ".modal-error", ".manager-add-staff-error", ".regular-guest-modal-error",
  ".session-inspection-message.error",
  ".performance-report-error", ".vp-error-banner", ".vp-success-banner",
  ".branch-details-alert", ".feedback-admin-alert", ".status-error-callout",
  ".profile-error", ".admin-notifications-error", ".dashboard-error"
].join(",");

const getToastKind = (element) => {
  const classes = element.className?.baseVal || element.className || "";
  if (/success|\bok\b/i.test(classes)) return "success";
  if (/warning/i.test(classes)) return "warning";
  if (/info/i.test(classes)) return "info";
  return "error";
};

export default function GlobalToastLayer() {
  useEffect(() => {
    const timers = new WeakMap();
    const lastMessages = new WeakMap();
    const dismissTimers = new WeakMap();

    const scheduleDismiss = (element) => {
      window.clearTimeout(timers.get(element));
      window.clearTimeout(dismissTimers.get(element));
      element.dataset.globalToastDismissed = "false";
      element.classList.remove("global-toast-leaving");
      timers.set(element, window.setTimeout(() => {
        element.classList.add("global-toast-leaving");
        dismissTimers.set(element, window.setTimeout(() => {
          element.dataset.globalToastDismissed = "true";
        }, 280));
      }, 3800));
    };

    const scan = () => {
      const active = [...document.querySelectorAll(TOAST_SELECTOR)];

      active.forEach((element) => {
        const message = element.textContent?.trim() || "";
        element.dataset.globalToast = "true";
        element.dataset.globalToastKind = getToastKind(element);
        if (lastMessages.get(element) !== message) {
          lastMessages.set(element, message);
          scheduleDismiss(element);
        }
      });

      let stackOffset = 0;
      active
        .filter((element) => element.dataset.globalToastDismissed !== "true")
        .forEach((element) => {
          element.style.setProperty("--global-toast-offset", `${stackOffset}px`);
          stackOffset += element.getBoundingClientRect().height + 10;
        });
    };

    scan();
    const observer = new MutationObserver(scan);
    observer.observe(document.getElementById("root") || document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });

    return () => {
      observer.disconnect();
      document.querySelectorAll('[data-global-toast="true"]').forEach((element) => {
        window.clearTimeout(timers.get(element));
        window.clearTimeout(dismissTimers.get(element));
        delete element.dataset.globalToast;
        delete element.dataset.globalToastKind;
        delete element.dataset.globalToastDismissed;
        element.classList.remove("global-toast-leaving");
        element.style.removeProperty("--global-toast-offset");
      });
    };
  }, []);

  return null;
}
