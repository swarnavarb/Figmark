import type { SellerPaymentDetails } from '@shared/models';
import { paymentWays } from '@shared/payments';
import '../styles/PayWays.css';

/**
 * Every way a store takes money, as the customer who owes it sees them: one
 * card per UPI app or bank account, with its QR screenshot to scan.
 */
export function PayWays({ payment, payee }: { payment: SellerPaymentDetails | null | undefined; payee?: string | null }) {
  const ways = paymentWays(payment);
  if (ways.length === 0) return null;
  return (
    <div className="payways">
      {ways.length > 1 && <span className="faint payways__lead">Pay whichever way suits you</span>}
      {ways.map((way, index) => {
        const rows: [string, string | null | undefined][] = [
          ['UPI', way.upiId],
          ['Name', way.accountName],
          ['Account', way.accountNumber],
          ['IFSC', way.ifsc],
          ['Note', way.instructions],
        ];
        return (
          <section key={index} className="payways__way">
            {(way.label || ways.length > 1) && <h3 className="payways__name">{way.label || `Way ${index + 1}`}</h3>}
            <dl className="payways__rows">
              {rows.filter(([, value]) => value).map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
              ))}
            </dl>
            {way.qrUrl && (
              <figure className="payways__qr">
                <a href={way.qrUrl} target="_blank" rel="noopener noreferrer">
                  <img loading="lazy" decoding="async" src={way.qrUrl} alt={`UPI QR code to pay ${payee ?? 'them'}`} />
                </a>
                <figcaption className="faint">Scan with any UPI app</figcaption>
              </figure>
            )}
          </section>
        );
      })}
    </div>
  );
}
