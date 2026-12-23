const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" });
/** The business date in Bangladesh as YYYY-MM-DD, counted from today. */
export const dhakaDate = (daysFromNow = 0) => day.format(new Date(Date.now() + daysFromNow * 86_400_000));
