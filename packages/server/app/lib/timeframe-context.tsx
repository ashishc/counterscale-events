import { createContext, useContext } from "react";

/**
 * The timeframe search params (`from`/`to`, or `last`/`unit`) that every card
 * must forward when it fetches.
 *
 * Each card loads its own data through a fetcher with an explicitly built param
 * list, so a param the card does not know about is simply absent from its
 * request -- and the loader then resolves the DEFAULT window. That is how picking
 * an absolute range once changed only the chart while every table and the stat
 * tiles quietly kept showing the last 7 days.
 *
 * A context is used rather than threading a prop because twelve near-identical
 * card wrappers sit between the dashboard and the two shared fetching
 * components; the wrappers have no interest in the timeframe.
 */
export type TimeframeParams = Record<string, string>;

const TimeframeParamsContext = createContext<TimeframeParams>({});

export const TimeframeParamsProvider = TimeframeParamsContext.Provider;

export function useTimeframeParams(): TimeframeParams {
    return useContext(TimeframeParamsContext);
}

/** Builds the params for a resolved timeframe, for the provider to publish. */
export function timeframeParamsFor(timeframe: {
    mode: "relative" | "absolute";
    last?: { amount: number; unit: string };
    from?: string;
    to?: string;
}): TimeframeParams {
    if (timeframe.mode === "absolute" && timeframe.from && timeframe.to) {
        return { from: timeframe.from, to: timeframe.to };
    }
    if (timeframe.last) {
        return {
            last: String(timeframe.last.amount),
            unit: timeframe.last.unit,
        };
    }
    return {};
}
