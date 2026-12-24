const DAY = 86_400_000;
/** The business date in Bangladesh as YYYY-MM-DD, counted from today or another moment. The country has kept UTC+6 all year since 2010. */
export const dhakaDate = (daysFromNow = 0, from: string | number = Date.now()) => new Date(new Date(from).getTime() + daysFromNow * DAY + DAY / 4).toISOString().slice(0, 10);
