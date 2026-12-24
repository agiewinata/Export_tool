import type { RulesResponse } from '../api';
import { Ext } from './ui';
import { t } from '../i18n';

/** For a product you added: what Muara knows, and where to confirm the rest */
export function Unchecked({ data }: { data: RulesResponse }) {
  return (
    <div className="unchecked">
      <p><b>{t('Not checked by hand for this product.')}</b> {t('The tariff is live from the World Bank. The papers are the ones every export needs. Rules only for this product, like an export ban, a licence or a lab test, may also apply.')}</p>
      <ul>
        <li><Ext href="https://insw.go.id">{t('INSW: Indonesia\'s rules for each HS code, including export bans and licences')}</Ext></li>
        <li><Ext href={data.epingUrl}>{t('ePing: new rules other countries announce for this kind of product')}</Ext></li>
        {data.importTax && <li><Ext href={data.importTax.link.url}>{data.importTax.link.label}</Ext></li>}
      </ul>
    </div>
  );
}

