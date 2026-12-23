const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" });
/** The business date in Bangladesh as YYYY-MM-DD, counted from today or another moment. */
export const dhakaDate = (daysFromNow = 0, from: string | number = Date.now()) => day.format(new Date(new Date(from).getTime() + daysFromNow * 86_400_000));
