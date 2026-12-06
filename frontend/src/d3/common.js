import * as d3 from "d3";

export function chooseTimeFormat(minDate, maxDate) {
    const diffTime = maxDate - minDate; // Разница в миллисекундах
    const diffDays = diffTime / (1000 * 60 * 60 * 24); // Преобразование в дни
    const diffHours = diffTime / (1000 * 60 * 60); // Преобразование в часы
    const diffMinutes = diffTime / (1000 * 60); // Преобразование в минуты

    let timeFormat, formatMask;

    // Определение интервала и соответствующей маски формата
    if (diffDays > 365) {
        timeFormat = d3.timeYear;
        formatMask = "%Y"; // Только год
    } else if (diffDays > 30) {
        timeFormat = d3.timeMonth;
        formatMask = "%m.%Y"; // Месяц и год
    } else if (diffDays > 7) {
        timeFormat = d3.timeWeek;
        formatMask = "%d.%m"; // День и месяц
    } else if (diffDays > 1) {
        timeFormat = d3.timeDay;
        formatMask = "%d.%m"; // День и месяц
    } else if (diffHours > 1) {
        timeFormat = d3.timeHour;
        formatMask = "%d.%m %H:%M"; // Часы и минуты, день и месяц
    } else if (diffMinutes > 1) {
        timeFormat = d3.timeMinute;
        formatMask = "%H:%M"; // Только часы и минуты
    } else {
        timeFormat = d3.timeSecond;
        formatMask = "%H:%M:%S"; // Часы, минуты и секунды
    }

    return { timeFormat, formatMask };
}
