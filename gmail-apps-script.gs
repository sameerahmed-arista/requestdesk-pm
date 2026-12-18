/**
 * Request Desk: Gmail capture.
 *
 * Label any client email "Log request" and within 5 minutes it is logged in
 * Request Desk. The label then changes to "Logged in Request Desk".
 *
 * Setup (once per teammate who wants it, takes 2 minutes):
 * 1. Go to https://script.google.com, click New project, paste this whole file.
 * 2. Change APP_URL and INTAKE_SECRET below (same value as INTAKE_SECRET in Vercel).
 * 3. Pick "setup" in the function menu at the top and click Run. Approve access.
 * That creates both labels and a trigger that checks every 5 minutes.
 */

const APP_URL = "https://your-app.vercel.app";
const INTAKE_SECRET = "paste-the-same-secret-as-in-vercel";

const TODO_LABEL = "Log request";
const DONE_LABEL = "Logged in Request Desk";

function setup() {
  getOrCreateLabel_(TODO_LABEL);
  getOrCreateLabel_(DONE_LABEL);
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === "logLabelledEmails"; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("logLabelledEmails").timeBased().everyMinutes(5).create();
  logLabelledEmails();
}

function logLabelledEmails() {
  const todo = getOrCreateLabel_(TODO_LABEL);
  const done = getOrCreateLabel_(DONE_LABEL);
  const me = Session.getActiveUser().getEmail().toLowerCase();
  const threads = todo.getThreads(0, 20);

  threads.forEach(function (thread) {
    const messages = thread.getMessages();
    // Use the latest message that someone else sent; fall back to the latest one.
    let message = messages[messages.length - 1];
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].getFrom().toLowerCase().indexOf(me) === -1) { message = messages[i]; break; }
    }

    const payload = {
      messageId: message.getId(),
      threadLink: "https://mail.google.com/mail/u/0/#all/" + thread.getId(),
      from: message.getFrom(),
      subject: message.getSubject(),
      date: message.getDate().toISOString(),
      body: stripQuotedReply_(message.getPlainBody()).slice(0, 15000),
      loggedBy: me,
    };

    const res = UrlFetchApp.fetch(APP_URL.replace(/\/$/, "") + "/api/intake/email", {
      method: "post",
      contentType: "application/json",
      headers: { Authorization: "Bearer " + INTAKE_SECRET },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    });

    if (res.getResponseCode() === 200) {
      thread.removeLabel(todo);
      thread.addLabel(done);
    } else {
      console.error("Request Desk refused " + thread.getFirstMessageSubject() + ": " + res.getContentText());
    }
  });
}

function stripQuotedReply_(text) {
  const cut = text.search(/\n(On .{5,200} wrote:|-{2,} ?Original Message ?-{2,}|From: .+\nSent: )/);
  return (cut > 0 ? text.slice(0, cut) : text).trim();
}

function getOrCreateLabel_(name) {
  return GmailApp.getUserLabelByName(name) || GmailApp.createLabel(name);
}
