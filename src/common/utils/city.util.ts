/** City with its state, for tables that link to `cities`. */
export const CITY_WITH_STATE_SELECT = {
  select: {
    id: true,
    name: true,
    state: { select: { id: true, code: true, name: true } },
  },
} as const;

type CityRef = { id: string; name: string };
type StateRef = { id: string; code: string; name: string };
type CityWithState = CityRef & { state: StateRef };

type WithCityAndState<T extends { city: CityWithState | null }> = Omit<
  T,
  'city'
> &
  (null extends T['city']
    ? { city: CityRef | null; state: StateRef | null }
    : { city: CityRef; state: StateRef });

/** Turns the nested `city.state` row into sibling `city` and `state` fields. */
export function withCityAndState<T extends { city: CityWithState | null }>(
  row: T,
): WithCityAndState<T> {
  const { city, ...rest } = row;
  return {
    ...rest,
    city: city ? { id: city.id, name: city.name } : null,
    state: city?.state ?? null,
  } as WithCityAndState<T>;
}
