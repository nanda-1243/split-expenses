/**
 * Keyword-based category guess for the add-expense fast path. M3 replaces the
 * static table with a learned map (the most-used category per normalized merchant).
 */
const RULES: [RegExp, string][] = [
  [/swiggy|zomato|dinner|lunch|breakfast|restaurant|cafe|coffee|pizza|biryani|dominos|kfc|mcdonald|food/i, 'cat_food'],
  [/bigbasket|blinkit|zepto|instamart|dmart|grocer|vegetable|milk|kirana/i, 'cat_groceries'],
  [/uber|ola|rapido|cab|taxi|auto|metro|petrol|diesel|fuel|parking|toll|bus/i, 'cat_transport'],
  [/flight|indigo|vistara|air ?india|train|irctc|hotel|airbnb|oyo|villa|hostel|stay|resort/i, 'cat_travel'],
  [/rent|maintenance|society/i, 'cat_rent'],
  [/electric|power|bescom|water|gas|wifi|wi-fi|broadband|internet|recharge|airtel|jio|bill/i, 'cat_utilities'],
  [/amazon|flipkart|myntra|ajio|shopping|clothes|shoes/i, 'cat_shopping'],
  [/movie|pvr|inox|bookmyshow|concert|game|bowling|party/i, 'cat_entertainment'],
  [/doctor|pharma|medicine|apollo|hospital|clinic|gym/i, 'cat_health'],
  [/netflix|spotify|prime|hotstar|youtube|subscription|icloud/i, 'cat_subscriptions'],
  [/beer|bar|pub|drinks|wine|liquor|alcohol/i, 'cat_drinks'],
  [/gift|birthday|wedding/i, 'cat_gifts'],
];

export function guessCategory(description: string): string | null {
  for (const [re, id] of RULES) if (re.test(description)) return id;
  return null;
}
