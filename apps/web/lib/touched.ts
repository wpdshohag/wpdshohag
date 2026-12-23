/** Whether the open page may hold work that is not saved yet: anything tapped or typed since it opened counts. */
let touched = false;

export const touch = () => { touched = true; };
/** Call when the work on a page is finished and nothing would be lost. */
export const settle = () => { touched = false; };
export const untouched = () => !touched;
