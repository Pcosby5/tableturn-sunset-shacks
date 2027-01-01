// Happy hour is 4.00 to 6.59 pm India time (UTC+5:30), whatever the server's zone
export function isHappyHour(at: Date): boolean {
  const minutes = (at.getUTCHours() * 60 + at.getUTCMinutes() + 330) % 1440;
  return minutes >= 16 * 60 && minutes < 19 * 60;
}

export function priceAt(item: { pricePaise: number; happyPricePaise: number | null }, at: Date) {
  const happyHour = item.happyPricePaise !== null && isHappyHour(at);
  return { happyHour, unitPricePaise: happyHour ? item.happyPricePaise! : item.pricePaise };
}
