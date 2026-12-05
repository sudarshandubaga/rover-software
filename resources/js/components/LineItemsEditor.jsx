import React from 'react';
import { Trash2 } from 'lucide-react';
import { computeQuoteItem, formatCurrency } from '../utils/billing';

const DEFAULT_PRESETS = [
    { label: '+ Toll Tax', description: 'Toll Tax', has_gst: false, gst_percent: 0 },
    { label: '+ Parking', description: 'Parking Charges', has_gst: false, gst_percent: 0 },
    { label: '+ Border Tax', description: 'Border Entry Tax', has_gst: false, gst_percent: 0 },
];

export default function LineItemsEditor({
    title = 'Line Items Details',
    subtitle = 'Add row discounts, adjust GST %, or uncheck GST for toll tax, parking, border entry & driver allowance.',
    items = [],
    summary,
    totalDiscount = 0,
    onAddItem,
    onChangeItem,
    onRemoveItem,
    onTotalDiscountChange,
    presets = DEFAULT_PRESETS,
}) {
    const safeSummary = summary || {
        rowDiscountTotal: 0,
        minBaseAdjustment: 0,
        minBaseApplied: false,
        minBasePrice: 0,
        subtotal: 0,
        gstTotal: 0,
        breakdown: [],
        grandTotal: 0,
    };

    return (
        <div className="border-t border-slate-100 pt-3">
            <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
                <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">{title}</h4>
                    <p className="text-[11px] text-slate-400">{subtitle}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                    {presets.map((preset) => (
                        <button
                            key={preset.label}
                            type="button"
                            onClick={() => onAddItem(preset)}
                            className="text-[11px] bg-slate-100 text-slate-700 font-semibold px-2 py-1 rounded hover:bg-slate-200"
                        >
                            {preset.label}
                        </button>
                    ))}
                    <button
                        type="button"
                        onClick={() => onAddItem(null)}
                        className="text-xs bg-indigo-50 text-indigo-600 font-semibold px-2.5 py-1 rounded-lg hover:bg-indigo-100 shrink-0"
                    >
                        + Add Line Item
                    </button>
                </div>
            </div>

            <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-2.5 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <div className="sm:col-span-3">Description</div>
                <div className="sm:col-span-1 text-center">Qty</div>
                <div className="sm:col-span-2">Rate (₹)</div>
                <div className="sm:col-span-2">Disc. (₹)</div>
                <div className="sm:col-span-2">GST (%)</div>
                <div className="sm:col-span-1 text-right">Amount</div>
                <div className="sm:col-span-1"></div>
            </div>

            <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                {items.map((item, idx) => {
                    const itemSummary = computeQuoteItem(item, { preserveRaw: true });
                    return (
                        <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2 rounded-lg border border-slate-100">
                            <div className="col-span-12 sm:col-span-3">
                                <input
                                    type="text"
                                    required
                                    value={item.description}
                                    onChange={(e) => onChangeItem(idx, 'description', e.target.value)}
                                    placeholder="Description (e.g. Innova / Toll Tax)"
                                    className="w-full bg-white border border-slate-200 rounded px-2 py-1.5 text-xs outline-none focus:border-indigo-500"
                                />
                            </div>
                            <div className="col-span-3 sm:col-span-1">
                                <input
                                    type="number"
                                    required
                                    min="0"
                                    step="any"
                                    value={item.qty}
                                    onChange={(e) => onChangeItem(idx, 'qty', e.target.value)}
                                    placeholder="Qty"
                                    className="w-full bg-white border border-slate-200 rounded px-1.5 py-1.5 text-xs text-center outline-none focus:border-indigo-500"
                                />
                            </div>
                            <div className="col-span-4 sm:col-span-2">
                                <input
                                    type="number"
                                    required
                                    min="0"
                                    step="0.01"
                                    value={item.rate}
                                    onChange={(e) => onChangeItem(idx, 'rate', e.target.value)}
                                    placeholder="Rate"
                                    className="w-full bg-white border border-slate-200 rounded px-2 py-1.5 text-xs outline-none focus:border-indigo-500"
                                />
                            </div>
                            <div className="col-span-5 sm:col-span-2">
                                <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={item.discount ?? 0}
                                    onChange={(e) => onChangeItem(idx, 'discount', e.target.value)}
                                    placeholder="0"
                                    className="w-full bg-white border border-slate-200 rounded px-2 py-1.5 text-xs outline-none focus:border-indigo-500"
                                />
                            </div>
                            <div className="col-span-7 sm:col-span-2 flex items-center gap-1.5">
                                <input
                                    type="checkbox"
                                    checked={Boolean(itemSummary.has_gst)}
                                    onChange={(e) => onChangeItem(idx, 'has_gst', e.target.checked)}
                                    title={itemSummary.has_gst ? 'Uncheck for No GST' : 'Check to apply GST'}
                                    className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0 cursor-pointer"
                                />
                                {itemSummary.has_gst ? (
                                    <div className="relative flex-1 min-w-0">
                                        <input
                                            type="number"
                                            min="0"
                                            max="100"
                                            step="0.01"
                                            value={item.gst_percent ?? ''}
                                            onChange={(e) => onChangeItem(idx, 'gst_percent', e.target.value)}
                                            placeholder="5"
                                            className="w-full bg-white border border-slate-200 rounded px-2 pr-5 py-1.5 text-xs outline-none focus:border-indigo-500"
                                        />
                                        <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400 pointer-events-none">%</span>
                                    </div>
                                ) : (
                                    <span className="text-[11px] font-medium text-slate-500 bg-slate-200/70 px-2 py-1 rounded">
                                        No GST
                                    </span>
                                )}
                            </div>
                            <div className="col-span-4 sm:col-span-1 text-right">
                                <div className="font-bold text-slate-700 text-xs">
                                    ₹{formatCurrency(itemSummary.amount)}
                                </div>
                                {itemSummary.gst_amount > 0 && (
                                    <div className="text-[10px] text-slate-400">
                                        +₹{formatCurrency(itemSummary.gst_amount)}
                                    </div>
                                )}
                            </div>
                            <div className="col-span-1 text-right">
                                <button
                                    type="button"
                                    onClick={() => onRemoveItem(idx)}
                                    className="text-slate-400 hover:text-rose-600 p-1 disabled:opacity-40"
                                    disabled={items.length === 1}
                                >
                                    <Trash2 size={15} />
                                </button>
                            </div>
                        </div>
                    );
                })}
            </div>

            <div className="mt-4 p-3.5 bg-indigo-50 rounded-lg border border-indigo-100 space-y-1.5">
                {safeSummary.rowDiscountTotal > 0 && (
                    <div className="flex justify-between items-center text-xs text-rose-600">
                        <span>Row Discounts Applied</span>
                        <span className="font-semibold">- ₹{formatCurrency(safeSummary.rowDiscountTotal)}</span>
                    </div>
                )}
                {safeSummary.minBaseAdjustment > 0 && (
                    <div className="flex justify-between items-center text-xs text-amber-700 font-medium">
                        <span>Min. Base Price Enforced (Floor ₹{formatCurrency(safeSummary.minBasePrice)})</span>
                        <span>+ ₹{formatCurrency(safeSummary.minBaseAdjustment)}</span>
                    </div>
                )}
                <div className="flex justify-between items-center text-xs text-indigo-800/80">
                    <span>Subtotal (Excl. GST)</span>
                    <span className="font-semibold">₹{formatCurrency(safeSummary.subtotal)}</span>
                </div>
                {safeSummary.breakdown && safeSummary.breakdown.length > 0 ? (
                    safeSummary.breakdown.map((grp) => (
                        <div key={grp.rateLabel} className="flex justify-between items-center text-xs text-indigo-800/80">
                            <span>GST ({grp.rateLabel}% on ₹{formatCurrency(grp.taxableAmount)})</span>
                            <span className="font-semibold">₹{formatCurrency(grp.gstAmount)}</span>
                        </div>
                    ))
                ) : (
                    <div className="flex justify-between items-center text-xs text-indigo-800/80">
                        <span>Total GST</span>
                        <span className="font-semibold">₹{formatCurrency(safeSummary.gstTotal)}</span>
                    </div>
                )}
                <div className="flex justify-between items-center text-xs text-indigo-900">
                    <span className="font-medium">Total Discount (₹)</span>
                    <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={totalDiscount ?? 0}
                        onChange={(e) => onTotalDiscountChange(e.target.value)}
                        className="w-28 bg-white border border-indigo-200 rounded px-2 py-1 text-xs text-right font-mono outline-none focus:border-indigo-500"
                    />
                </div>
                {safeSummary.minBaseApplied && (
                    <div className="text-[11px] text-amber-700 font-medium">
                        Minimum billable price is enforced at Booking Type base price (₹{formatCurrency(safeSummary.minBasePrice)}).
                    </div>
                )}
                <div className="flex justify-between items-center pt-1.5 border-t border-indigo-200/70">
                    <span className="font-bold text-indigo-900">Grand Total Amount:</span>
                    <span className="font-black text-lg text-indigo-600">₹{formatCurrency(safeSummary.grandTotal)}</span>
                </div>
            </div>
        </div>
    );
}

