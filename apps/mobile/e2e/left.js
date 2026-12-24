// The example shop's figures move with the calendar, so what must be left is worked out from what the screen says before the payment.
var bangla = "০১২৩৪৫৬৭৮৯";
var parts = maestro.copiedText.split("৳")[1].trim().replace(/,/g, "").replace(/[০-৯]/g, function (d) { return bangla.indexOf(d); }).split(".");
var left = String(parseInt(parts[0], 10) - parseInt(PAID, 10)).replace(/\B(?=(\d{3})+$)/g, ",") + (parts[1] ? "." + parts[1] : "");
output.left = "৳" + left.replace(/[0-9]/g, function (d) { return bangla.charAt(Number(d)); });
