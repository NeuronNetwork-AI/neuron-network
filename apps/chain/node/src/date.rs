const DAY_SECS: i64 = 86_400;
const DAY_CHARS: usize = 10;

pub fn utc(at: i64) -> String {
    let (days, secs) = (at.div_euclid(DAY_SECS), at.rem_euclid(DAY_SECS));
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02} {:02}:{:02}:{:02}Z",
        secs / 3_600,
        secs % 3_600 / 60,
        secs % 60
    )
}

pub fn day(at: i64) -> String {
    let mut date = utc(at);
    date.truncate(DAY_CHARS);
    date
}

pub fn is_day(text: &str) -> bool {
    let parts: Vec<&str> = text.split('-').collect();
    let has_shape = parts.iter().map(|part| part.len()).eq([4, 2, 2]);
    let numbers: Vec<u32> = parts.iter().flat_map(|part| part.parse()).collect();
    has_shape
        && matches!(numbers[..], [_, month, day] if (1..=12).contains(&month) && (1..=31).contains(&day))
}

pub fn is_same_day(one: i64, other: i64) -> bool {
    one.div_euclid(DAY_SECS) == other.div_euclid(DAY_SECS)
}
