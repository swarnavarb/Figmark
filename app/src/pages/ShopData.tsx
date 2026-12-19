/*
 * The shop's data screens - Insights, Data sections, Sales, the profit calculator -
 * as one lazy chunk with one stylesheet. They share their classes with each
 * other and with nothing in the console itself, so the console no longer
 * downloads their code or rules until one of them is opened.
 */
import '../styles/ShopData.css';

export { CustomersSection, DataOverviewSection, ItemsDataSection, OperationsSection, RealProfitSection } from './DataSections';
export { SalesPanel } from './SalesPanel';
export { ProfitCalculator } from './ProfitCalculator';
