import { describe, expect, it } from 'vitest';
import { parseSharedText } from '../src/domain/orderText';

const TODAY = '2026-12-18';
const p = (text: string, subject?: string) => parseSharedText(text, subject, TODAY);

describe('order confirmation emails', () => {
  it('Swiggy: grand total after discount, not item prices or savings', () => {
    const r = p(
      `Your order from Meghana Foods was delivered
Order ID: 178234567890
Ordered on 16 Dec 2026, 8:41 PM
Chicken Biryani x 1   ₹349.00
Paneer Tikka x 1      ₹289.00
Item Total            ₹638.00
Delivery Fee          ₹39.00
Discount             -₹120.00
Taxes                 ₹31.90
Grand Total           ₹588.90
You saved ₹120 on this order`,
      'Your Swiggy order summary',
    );
    expect(r).toMatchObject({ direction: 'debit', amountMinor: 58890, merchant: 'Swiggy', occurredOn: '2026-12-16', reference: '178234567890', kind: 'order' });
    expect(r!.dedupeKey).toBe('share:swiggy:178234567890');
  });

  it('Zomato: "Total paid" with Rs. and the value on the next line', () => {
    const r = p(`Thank you for ordering from Burger Point!\nOrder #ZM91827364\nSubtotal\nRs. 450\nDelivery charges\nRs. 30\nTotal paid\nRs. 455.50\nPaid via UPI`, 'Zomato order delivered');
    expect(r).toMatchObject({ amountMinor: 45550, merchant: 'Zomato', reference: 'ZM91827364' });
  });

  it('Amazon: Order Total with INR and an Amazon-style order id', () => {
    const r = p(`Hello,\nThank you for shopping with us. Your order has been placed.\nOrder #405-1234567-7654321\nPlaced on Monday, December 14, 2026\nItem Subtotal: INR 1,299.00\nShipping: INR 40.00\nPromotion Applied: -INR 40.00\nOrder Total: INR 1,299.00`, 'Your Amazon.in order #405-1234567-7654321');
    expect(r).toMatchObject({ amountMinor: 129900, merchant: 'Amazon', reference: '405-1234567-7654321', occurredOn: '2026-12-14' });
  });

  it('Flipkart: "Amount Paid" beats MRP and item lines', () => {
    const r = p(`Order Confirmed\nOrder ID OD432109876543210\nWireless Mouse\nMRP ₹1,499\nSelling Price ₹799\nYou saved ₹700\nAmount Paid ₹799`, 'Flipkart: Your order is confirmed');
    expect(r).toMatchObject({ amountMinor: 79900, merchant: 'Flipkart', reference: 'OD432109876543210' });
  });

  it('Zepto: bill total with ₹ and /-', () => {
    const r = p(`Your Zepto order is delivered!\nOrder No: ZP2026121800042\nItems (7)  ₹612/-\nHandling charges ₹4/-\nBill Total ₹616/-`);
    expect(r).toMatchObject({ amountMinor: 61600, merchant: 'Zepto', reference: 'ZP2026121800042' });
  });

  it('Blinkit: "To pay" and a date in dd/mm/yyyy', () => {
    const r = p(`Blinkit\nOrder ID: 9876543210\nOrder date: 15/12/2026\nGrocery items ₹410\nTo pay ₹432`);
    expect(r).toMatchObject({ amountMinor: 43200, merchant: 'Blinkit', occurredOn: '2026-12-15' });
  });

  it('Instamart is detected before Swiggy', () => {
    expect(p(`Swiggy Instamart order delivered\nOrder ID 55443322\nGrand Total ₹233`)?.merchant).toBe('Swiggy Instamart');
  });

  it('Myntra: net payable', () => {
    expect(p(`Myntra order confirmed\nOrder No. 1234-5678901-2345\nTotal MRP ₹3,998\nDiscount on MRP -₹1,600\nNet Payable ₹2,398`)).toMatchObject({ amountMinor: 239800, merchant: 'Myntra' });
  });

  it('BigBasket: total amount, paise kept', () => {
    expect(p(`Your bigbasket order is out for delivery\nOrder ID: BB123456789\nTotal Amount: Rs 1,045.75`)).toMatchObject({ amountMinor: 104575, merchant: 'BigBasket' });
  });

  it('BookMyShow booking with booking id', () => {
    expect(p(`BookMyShow\nBooking ID: WXYZ1234\nBooked on 12 Dec 2026\nTicket amount ₹500\nConvenience fee ₹59\nTotal amount ₹559`)).toMatchObject({ amountMinor: 55900, merchant: 'BookMyShow', reference: 'WXYZ1234', occurredOn: '2026-12-12' });
  });

  it('IRCTC ticket uses the PNR as reference', () => {
    expect(p(`IRCTC e-ticket\nPNR No: 4512345678\nTotal Fare ₹1,235.00\nAmount Paid ₹1,253.60`)).toMatchObject({ merchant: 'IRCTC', reference: '4512345678', amountMinor: 125360 });
  });

  it('Uber trip receipt: total, trip date', () => {
    expect(p(`Thanks for riding with Uber\nDecember 13, 2026\nTrip fare ₹212.40\nTotal ₹230.00\nPaid by UPI`)).toMatchObject({ merchant: 'Uber', amountMinor: 23000, occurredOn: '2026-12-13' });
  });

  it("Domino's receipt", () => {
    expect(p(`Domino's Pizza\nOrder No: 8812\nTotal Payable: ₹598`)).toMatchObject({ merchant: "Domino's", amountMinor: 59800 });
  });

  it('From: header names an unknown store', () => {
    expect(p(`From: Corner Bakery <orders@cornerbakery.example>\nDate: Wed, 16 Dec 2026 10:15:00 +0530\nYour receipt\nGrand Total: ₹185`)).toMatchObject({ merchant: 'Corner Bakery', amountMinor: 18500, occurredOn: '2026-12-16' });
  });

  it('same order shared twice yields the same key', () => {
    const t = `Swiggy\nOrder ID: 111222333\nGrand Total ₹200`;
    expect(p(t)!.dedupeKey).toBe(p(`${t}\n\nSent from my phone`)!.dedupeKey);
  });

  it('a later/other date label does not override "Ordered on"', () => {
    expect(p(`Zomato\nOrdered on 10 Dec 2026\nOrder #A1234\nTotal ₹300`)?.occurredOn).toBe('2026-12-10');
  });

  it('a future date is clamped to today', () => {
    expect(p(`Flipkart\nOrder ID OD1234567\nDelivery expected by 24 Dec 2026\nAmount Paid ₹99`)?.occurredOn).toBe(TODAY);
  });

  it('without any date uses today', () => {
    expect(p(`Swiggy order\nOrder ID 9988776655\nGrand Total ₹120`)?.occurredOn).toBe(TODAY);
  });
});

describe('refunds, cancellations, failures, promotions', () => {
  it('refund initiated is a credit', () => {
    expect(p(`Refund of ₹349.00 has been initiated to your original payment method for order 178234567890.`, 'Swiggy refund')).toMatchObject({ direction: 'credit', amountMinor: 34900, merchant: 'Swiggy' });
  });

  it('"₹x refunded" phrasing', () => {
    expect(p(`Amazon: Rs.1,299 refunded for order #405-1234567-7654321. It will reflect in 3-5 days.`)).toMatchObject({ direction: 'credit', amountMinor: 129900 });
  });

  it('cancelled order without a refund amount → null', () => {
    expect(p(`Your Zomato order #ZM1234 has been cancelled. Total ₹455.`)).toBeNull();
  });

  it('cancelled with refund → credit for the refund', () => {
    expect(p(`Your order has been cancelled. Refund of ₹455 will be credited in 5-7 days.`, 'Zomato')).toMatchObject({ direction: 'credit', amountMinor: 45500 });
  });

  it('failed payment → null', () => {
    expect(p(`Swiggy: Payment failed for order 123456. Amount ₹250 was not charged. Total ₹250`)).toBeNull();
  });

  it('promotion with offer amounts → null', () => {
    expect(p(`Flat ₹150 OFF on orders above ₹499! Use code FEAST150. Order now on Swiggy.`)).toBeNull();
  });

  it('cashback offer → null', () => {
    expect(p(`Get up to ₹100 cashback on your next Zepto order. Offer valid till Sunday.`)).toBeNull();
  });

  it('plain text without money → null', () => {
    expect(p('Hey, see you at 8?')).toBeNull();
    expect(p('')).toBeNull();
  });
});

describe('bank / UPI texts go through the SMS parser', () => {
  it('bank debit SMS keeps the SMS ref key (dedupes with the inbox)', () => {
    const r = p('Rs.480.00 debited from A/c XX1234 on 16-12-26 to VPA zomato@hdfcbank. UPI Ref 434598761234');
    expect(r).toMatchObject({ kind: 'payment', direction: 'debit', amountMinor: 48000, reference: '434598761234', occurredOn: '2026-12-16' });
    expect(r!.dedupeKey).toBe('ref:434598761234');
  });

  it('UPI app screen text "Paid ₹250 to Ravi" falls back to the SMS parser', () => {
    expect(p('Paid ₹250 to Ravi Kumar\nUPI transaction ID 434512340000\nPaid via HDFC Bank')).toMatchObject({ direction: 'debit', amountMinor: 25000 });
  });

  it('salary credit SMS is a credit', () => {
    expect(p('Your A/C XXXXX123 Credited INR 85,000.00 on 01/12/26 -Deposit by transfer from ACME LTD.')).toMatchObject({ direction: 'credit', amountMinor: 8500000 });
  });

  it('OTP text → null', () => {
    expect(p('482913 is the OTP for your transaction of INR 2,499.00 at FLIPKART. Do not share.')).toBeNull();
  });
});

describe('currency formats', () => {
  it.each([
    ['Grand Total: ₹1,234.50', 123450],
    ['Grand Total: ₹ 1,234.50', 123450],
    ['Grand Total: Rs.1234.5', 123450],
    ['Grand Total: Rs 1,234', 123400],
    ['Grand Total: INR 1,234.50', 123450],
    ['Grand Total: inr1234', 123400],
    ['Grand Total ₹1,23,456.00', 12345600],
  ])('%s', (line, minor) => {
    expect(p(`Swiggy order\nOrder ID 123456\n${line}`)?.amountMinor).toBe(minor);
  });
});
