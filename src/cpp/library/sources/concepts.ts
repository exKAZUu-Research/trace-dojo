import type { LibrarySource } from '../librarySources';
import { INVOKE } from './invoke';
import { TYPE_TRAITS } from './typeTraits';

/**
 * The concepts of `<concepts>` that the ones the compiler evaluates (`std::same_as`, `std::convertible_to`, ...) and
 * the type traits express. `std::assignable_from` checks the common type where the standard checks the common
 * reference, which agrees for every type with a common type.
 */
export const CONCEPTS: LibrarySource = {
  names: [
    'destructible',
    'constructible_from',
    'move_constructible',
    'assignable_from',
    'movable',
    'copyable',
    'semiregular',
    'regular',
    'invocable',
    'regular_invocable',
    'predicate',
  ],
  uses: [TYPE_TRAITS, INVOKE],
  source: String.raw`
template <class T>
concept destructible = is_destructible_v<T>;
template <class T, class... Args>
concept constructible_from = destructible<T> && is_constructible_v<T, Args...>;
template <class T>
concept move_constructible = constructible_from<T, T> && std::convertible_to<T, T>;
template <class LHS, class RHS>
concept assignable_from =
    is_lvalue_reference_v<LHS> &&
    requires { typename common_type_t<remove_cvref_t<LHS>, remove_cvref_t<RHS>>; } &&
    requires(LHS lhs, RHS&& rhs) { { lhs = static_cast<RHS&&>(rhs) } -> std::same_as<LHS>; };
template <class T>
concept movable = is_object_v<T> && move_constructible<T> && assignable_from<T&, T>;
template <class T>
concept copyable = std::copy_constructible<T> && movable<T> && assignable_from<T&, T&> &&
                   assignable_from<T&, const T&> && assignable_from<T&, const T>;
template <class T>
concept semiregular = copyable<T> && std::default_initializable<T>;
template <class T>
concept regular = semiregular<T> && std::equality_comparable<T>;
template <class F, class... Args>
concept invocable = requires(F&& f, Args&&... args) { std::invoke(static_cast<F&&>(f), static_cast<Args&&>(args)...); };
template <class F, class... Args>
concept regular_invocable = invocable<F, Args...>;
template <class F, class... Args>
concept predicate = regular_invocable<F, Args...> && std::convertible_to<invoke_result_t<F, Args...>, bool>;
`,
};
