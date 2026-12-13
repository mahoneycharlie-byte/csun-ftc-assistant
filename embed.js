// Registers an open_url client tool on the embedded widget.
// The matching client tool named "open_url" must also exist in the agent's tool config.
// Only https links on the CSUN allow-list are opened.
(function () {
  var ALLOWED_HOSTS = ["csun.edu", "www.csun.edu", "canvas.csun.edu", "csun.hosted.panopto.com"];

  function isAllowed(raw) {
    try {
      var u = new URL(String(raw));
      if (u.protocol !== "https:") return false;
      return ALLOWED_HOSTS.indexOf(u.hostname.toLowerCase()) !== -1;
    } catch (e) {
      return false;
    }
  }

  function openUrl(params) {
    var url = params && params.url;
    if (!isAllowed(url)) return "That link is not on the allowed CSUN list, so I did not open it.";
    var w = window.open(url, "_blank", "noopener,noreferrer");
    if (!w) return "The browser blocked opening the link. The link is: " + url;
    return "Opened " + url;
  }

  function attach() {
    var widget = document.querySelector("elevenlabs-convai");
    if (!widget) return;
    widget.addEventListener("elevenlabs-convai:call", function (event) {
      event.detail.config.clientTools = { open_url: openUrl };
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", attach);
  else attach();
})();
