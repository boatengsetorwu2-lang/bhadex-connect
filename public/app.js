const $ = (selector) => document.querySelector(selector);
const modal = $("#modal");

function closeModal() { modal.hidden = true; }
$("#pairBtn").addEventListener("click", () => { modal.hidden = false; });
$("#closeModal").addEventListener("click", closeModal);
$("#gotIt").addEventListener("click", closeModal);
modal.addEventListener("click", (event) => { if (event.target === modal) closeModal(); });

$("#menuBtn").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
document.querySelectorAll(".nav-link").forEach(link => {
  link.addEventListener("click", () => {
    document.querySelectorAll(".nav-link").forEach(item => item.classList.remove("active"));
    link.classList.add("active");
    $("#sidebar").classList.remove("open");
  });
});

function updateNetworkStatus() {
  const online = navigator.onLine;
  $("#networkStatus").textContent = online ? "Online" : "Offline";
  $(".network-pill").classList.toggle("offline", !online);
}
window.addEventListener("online", updateNetworkStatus);
window.addEventListener("offline", updateNetworkStatus);
updateNetworkStatus();

$("#year").textContent = new Date().getFullYear();
$("#helpBtn").addEventListener("click", () => {
  alert("BHADEX CONNECT is at its foundation stage. Device pairing and transfer services will be added in the next stages.");
});

if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/service-worker.js").catch(error => {
      console.warn("Offline support could not be registered:", error);
    });
  });
}
