import type { LibrarySource } from '../librarySources';
import { TYPE_TRAITS } from './typeTraits';

export const INTEGER_SEQUENCE: LibrarySource = {
  names: ['integer_sequence', 'index_sequence', 'make_integer_sequence', 'make_index_sequence', 'index_sequence_for'],
  source: String.raw`
template <class T, T... I>
struct integer_sequence {
  using value_type = T;
  static constexpr unsigned long size() noexcept { return sizeof...(I); }
};
template <unsigned long... I>
using index_sequence = integer_sequence<unsigned long, I...>;

template <class T, T N, T... I>
struct __make_sequence : __make_sequence<T, N - 1, N - 1, I...> {};
template <class T, T... I>
struct __make_sequence<T, 0, I...> {
  using type = integer_sequence<T, I...>;
};
template <class T, T N>
using make_integer_sequence = typename __make_sequence<T, N>::type;
template <unsigned long N>
using make_index_sequence = make_integer_sequence<unsigned long, N>;
template <class... T>
using index_sequence_for = make_index_sequence<sizeof...(T)>;
`,
};

export const PACK_TYPES: LibrarySource = {
  names: [],
  uses: [TYPE_TRAITS],
  source: String.raw`
template <unsigned long I, class... T>
struct __type_at;
template <class H, class... R>
struct __type_at<0, H, R...> {
  using type = H;
};
template <unsigned long I, class H, class... R>
struct __type_at<I, H, R...> : __type_at<I - 1, R...> {};

// sizeof...(U) when T is not in U or is in it more than once.
template <class T, class... U>
constexpr unsigned long __index_of() {
  constexpr bool same[] = {is_same_v<T, U>..., false};
  unsigned long found = sizeof...(U);
  for (unsigned long i = 0; i < sizeof...(U); ++i) {
    if (same[i]) {
      if (found != sizeof...(U)) return sizeof...(U);
      found = i;
    }
  }
  return found;
}
`,
};

export const TUPLE: LibrarySource = {
  names: [
    'tuple',
    'tuple_size',
    'tuple_size_v',
    'tuple_element',
    'tuple_element_t',
    'get',
    'make_tuple',
    'tie',
    'forward_as_tuple',
    'ignore',
    'apply',
    'tuple_cat',
    'make_from_tuple',
    'unwrap_reference',
    'unwrap_reference_t',
    'unwrap_ref_decay',
    'unwrap_ref_decay_t',
  ],
  uses: [TYPE_TRAITS, INTEGER_SEQUENCE, PACK_TYPES],
  source: String.raw`
template <class... T>
class tuple;

template <>
class tuple<> {
public:
  constexpr tuple() noexcept = default;
  void swap(tuple&) noexcept {}
};

// The first element is held in a base declared before the tuple of the rest, so that the elements are constructed in
// order and destroyed in reverse. The leaf's index keeps two leaves of one element type distinct bases. A tuple of one
// element does not derive from tuple<>, as sizeof rejects a class with an empty base after its first.
template <unsigned long I, class H>
struct __tuple_leaf {
  H __head;

  constexpr __tuple_leaf() : __head() {}
  template <class U>
    requires(!is_same_v<remove_cvref_t<U>, __tuple_leaf>)
  constexpr __tuple_leaf(U&& u) : __head(std::forward<U>(u)) {}
};
template <class H, class... R>
using __first_leaf = __tuple_leaf<sizeof...(R), H>;

template <class H, class... R>
class tuple<H, R...> : public __first_leaf<H, R...>, public tuple<R...> {
  using __leaf = __first_leaf<H, R...>;

public:
  template <class D = H>
    requires(is_default_constructible_v<D>)
  constexpr tuple() : __leaf(), tuple<R...>() {}
  template <class U, class... V>
    requires(sizeof...(V) == sizeof...(R))
  constexpr tuple(U&& head, V&&... tail) : __leaf(std::forward<U>(head)), tuple<R...>(std::forward<V>(tail)...) {}
  // The elements' own types let a braced list initialize an element, which the forwarding constructor cannot deduce.
  constexpr tuple(const H& head, const R&... tail) : __leaf(head), tuple<R...>(tail...) {}
  template <class UH, class... UR>
    requires(sizeof...(UR) == sizeof...(R) && !is_same_v<tuple<UH, UR...>, tuple>)
  constexpr tuple(const tuple<UH, UR...>& other)
      : __leaf(other.__first()), tuple<R...>(static_cast<const tuple<UR...>&>(other)) {}
  template <class UH, class... UR>
    requires(sizeof...(UR) == sizeof...(R) && !is_same_v<tuple<UH, UR...>, tuple>)
  constexpr tuple(tuple<UH, UR...>&& other)
      : __leaf(std::forward<UH>(other.__first())), tuple<R...>(static_cast<tuple<UR...>&&>(other)) {}
  template <class A, class B>
    requires(sizeof...(R) == 1)
  constexpr tuple(const std::pair<A, B>& p) : __leaf(p.first), tuple<R...>(p.second) {}
  tuple(const tuple&) = default;
  tuple(tuple&&) = default;

  // The copy and move reach the elements by casts, not __first() and __tail(), since a container's moves call these
  // for every element and each call is an operation of the program's budget.
  constexpr tuple& operator=(const tuple& other) {
    static_cast<__leaf&>(*this).__head = static_cast<const __leaf&>(other).__head;
    static_cast<tuple<R...>&>(*this) = static_cast<const tuple<R...>&>(other);
    return *this;
  }
  constexpr tuple& operator=(tuple&& other) {
    static_cast<__leaf&>(*this).__head = std::forward<H>(static_cast<__leaf&>(other).__head);
    static_cast<tuple<R...>&>(*this) = static_cast<tuple<R...>&&>(other);
    return *this;
  }
  template <class UH, class... UR>
    requires(sizeof...(UR) == sizeof...(R))
  constexpr tuple& operator=(const tuple<UH, UR...>& other) {
    __first() = other.__first();
    __tail() = static_cast<const tuple<UR...>&>(other);
    return *this;
  }
  template <class UH, class... UR>
    requires(sizeof...(UR) == sizeof...(R))
  constexpr tuple& operator=(tuple<UH, UR...>&& other) {
    __first() = std::forward<UH>(other.__first());
    __tail() = static_cast<tuple<UR...>&&>(other);
    return *this;
  }
  template <class A, class B>
    requires(sizeof...(R) == 1)
  constexpr tuple& operator=(const std::pair<A, B>& p) {
    __first() = p.first;
    __tail().__first() = p.second;
    return *this;
  }

  void swap(tuple& other) {
    using std::swap;
    swap(__first(), other.__first());
    __tail().swap(other.__tail());
  }

  constexpr H& __first() noexcept { return static_cast<__leaf&>(*this).__head; }
  constexpr const H& __first() const noexcept { return static_cast<const __leaf&>(*this).__head; }
  constexpr tuple<R...>& __tail() noexcept { return *this; }
  constexpr const tuple<R...>& __tail() const noexcept { return *this; }
};

template <class H>
class tuple<H> : public __first_leaf<H> {
  using __leaf = __first_leaf<H>;

public:
  template <class D = H>
    requires(is_default_constructible_v<D>)
  constexpr tuple() : __leaf() {}
  template <class U>
    requires(!is_same_v<remove_cvref_t<U>, tuple> && is_constructible_v<H, U &&>)
  constexpr tuple(U&& head) : __leaf(std::forward<U>(head)) {}
  constexpr tuple(const H& head) : __leaf(head) {}
  template <class UH>
    requires(!is_same_v<UH, H>)
  constexpr tuple(const tuple<UH>& other) : __leaf(other.__first()) {}
  template <class UH>
    requires(!is_same_v<UH, H>)
  constexpr tuple(tuple<UH>&& other) : __leaf(std::forward<UH>(other.__first())) {}
  tuple(const tuple&) = default;
  tuple(tuple&&) = default;

  constexpr tuple& operator=(const tuple& other) {
    static_cast<__leaf&>(*this).__head = static_cast<const __leaf&>(other).__head;
    return *this;
  }
  constexpr tuple& operator=(tuple&& other) {
    static_cast<__leaf&>(*this).__head = std::forward<H>(static_cast<__leaf&>(other).__head);
    return *this;
  }
  template <class UH>
  constexpr tuple& operator=(const tuple<UH>& other) {
    __first() = other.__first();
    return *this;
  }
  template <class UH>
  constexpr tuple& operator=(tuple<UH>&& other) {
    __first() = std::forward<UH>(other.__first());
    return *this;
  }

  void swap(tuple& other) {
    using std::swap;
    swap(__first(), other.__first());
  }

  constexpr H& __first() noexcept { return static_cast<__leaf&>(*this).__head; }
  constexpr const H& __first() const noexcept { return static_cast<const __leaf&>(*this).__head; }
};

template <class... T>
tuple(T...) -> tuple<T...>;
template <class A, class B>
tuple(std::pair<A, B>) -> tuple<A, B>;

template <class T>
struct tuple_size;
template <class T>
struct tuple_size<const T> : integral_constant<unsigned long, tuple_size<T>::value> {};
template <class... T>
struct tuple_size<tuple<T...>> : integral_constant<unsigned long, sizeof...(T)> {};
template <class A, class B>
struct tuple_size<std::pair<A, B>> : integral_constant<unsigned long, 2> {};
template <class T, unsigned long N>
struct tuple_size<std::array<T, N>> : integral_constant<unsigned long, N> {};
template <class T>
inline constexpr unsigned long tuple_size_v = tuple_size<T>::value;

template <unsigned long I, class T>
struct tuple_element;
template <unsigned long I, class T>
struct tuple_element<I, const T> {
  using type = add_const_t<typename tuple_element<I, T>::type>;
};
template <class H, class... R>
struct tuple_element<0, tuple<H, R...>> {
  using type = H;
};
template <unsigned long I, class H, class... R>
struct tuple_element<I, tuple<H, R...>> : tuple_element<I - 1, tuple<R...>> {};
template <class A, class B>
struct tuple_element<0, std::pair<A, B>> {
  using type = A;
};
template <class A, class B>
struct tuple_element<1, std::pair<A, B>> {
  using type = B;
};
template <unsigned long I, class T, unsigned long N>
struct tuple_element<I, std::array<T, N>> {
  using type = T;
};
template <unsigned long I, class T>
using tuple_element_t = typename tuple_element<I, T>::type;

template <unsigned long I>
struct __tuple_at {
  template <class H, class... R>
  static constexpr auto& get(tuple<H, R...>& t) noexcept {
    return __tuple_at<I - 1>::get(t.__tail());
  }
  template <class H, class... R>
  static constexpr decltype(auto) get(const tuple<H, R...>& t) noexcept {
    return __tuple_at<I - 1>::get(t.__tail());
  }
};
template <>
struct __tuple_at<0> {
  template <class H, class... R>
  static constexpr auto& get(tuple<H, R...>& t) noexcept {
    return t.__first();
  }
  template <class H, class... R>
  static constexpr decltype(auto) get(const tuple<H, R...>& t) noexcept {
    return t.__first();
  }
};

template <unsigned long I, class... T>
  requires(I < sizeof...(T))
constexpr tuple_element_t<I, tuple<T...>>& get(tuple<T...>& t) noexcept {
  return __tuple_at<I>::get(t);
}
template <unsigned long I, class... T>
  requires(I < sizeof...(T))
constexpr const tuple_element_t<I, tuple<T...>>& get(const tuple<T...>& t) noexcept {
  return __tuple_at<I>::get(t);
}
template <unsigned long I, class... T>
  requires(I < sizeof...(T))
constexpr tuple_element_t<I, tuple<T...>>&& get(tuple<T...>&& t) noexcept {
  return static_cast<tuple_element_t<I, tuple<T...>>&&>(__tuple_at<I>::get(t));
}

template <unsigned long I, class A, class B>
  requires(I < 2)
constexpr tuple_element_t<I, std::pair<A, B>>& get(std::pair<A, B>& p) noexcept {
  if constexpr (I == 0) return p.first;
  else return p.second;
}
template <unsigned long I, class A, class B>
  requires(I < 2)
constexpr const tuple_element_t<I, std::pair<A, B>>& get(const std::pair<A, B>& p) noexcept {
  if constexpr (I == 0) return p.first;
  else return p.second;
}
template <unsigned long I, class A, class B>
  requires(I < 2)
constexpr tuple_element_t<I, std::pair<A, B>>&& get(std::pair<A, B>&& p) noexcept {
  return static_cast<tuple_element_t<I, std::pair<A, B>>&&>(std::get<I>(p));
}
template <unsigned long I, class T, unsigned long N>
  requires(I < N)
constexpr T& get(std::array<T, N>& a) noexcept {
  return a[I];
}
template <unsigned long I, class T, unsigned long N>
  requires(I < N)
constexpr const T& get(const std::array<T, N>& a) noexcept {
  return a[I];
}
template <unsigned long I, class T, unsigned long N>
  requires(I < N)
constexpr T&& get(std::array<T, N>&& a) noexcept {
  return static_cast<T&&>(a[I]);
}
template <class T, class A, class B>
  requires(is_same_v<T, A> != is_same_v<T, B>)
constexpr T& get(std::pair<A, B>& p) noexcept {
  if constexpr (is_same_v<T, A>) return p.first;
  else return p.second;
}
template <class T, class A, class B>
  requires(is_same_v<T, A> != is_same_v<T, B>)
constexpr const T& get(const std::pair<A, B>& p) noexcept {
  if constexpr (is_same_v<T, A>) return p.first;
  else return p.second;
}
template <class T, class A, class B>
  requires(is_same_v<T, A> != is_same_v<T, B>)
constexpr T&& get(std::pair<A, B>&& p) noexcept {
  return static_cast<T&&>(std::get<T>(p));
}

template <class T, class... U>
  requires(__index_of<T, U...>() < sizeof...(U))
constexpr T& get(tuple<U...>& t) noexcept {
  return __tuple_at<__index_of<T, U...>()>::get(t);
}
template <class T, class... U>
  requires(__index_of<T, U...>() < sizeof...(U))
constexpr const T& get(const tuple<U...>& t) noexcept {
  return __tuple_at<__index_of<T, U...>()>::get(t);
}
template <class T, class... U>
  requires(__index_of<T, U...>() < sizeof...(U))
constexpr T&& get(tuple<U...>&& t) noexcept {
  return static_cast<T&&>(__tuple_at<__index_of<T, U...>()>::get(t));
}

template <class T>
class reference_wrapper;
template <class T>
struct unwrap_reference {
  using type = T;
};
template <class T>
struct unwrap_reference<reference_wrapper<T>> {
  using type = T&;
};
template <class T>
using unwrap_reference_t = typename unwrap_reference<T>::type;
template <class T>
struct unwrap_ref_decay : unwrap_reference<decay_t<T>> {};
template <class T>
using unwrap_ref_decay_t = typename unwrap_ref_decay<T>::type;
template <class T>
constexpr decltype(auto) __unwrap_ref_argument(T&& t) noexcept {
  if constexpr (is_same_v<unwrap_ref_decay_t<T>, decay_t<T>>) return std::forward<T>(t);
  else return t.get();
}
// A std::ref or std::cref argument makes a reference element. The element is given the referent itself, as binding a
// reference member through the wrapper's conversion is read here as binding a temporary.
template <class... T>
constexpr tuple<unwrap_ref_decay_t<T>...> make_tuple(T&&... t) {
  return tuple<unwrap_ref_decay_t<T>...>(__unwrap_ref_argument(std::forward<T>(t))...);
}
template <class... T>
constexpr tuple<T&...> tie(T&... t) noexcept {
  return tuple<T&...>(t...);
}
template <class... T>
constexpr tuple<T&&...> forward_as_tuple(T&&... t) noexcept {
  return tuple<T&&...>(std::forward<T>(t)...);
}

struct __ignore_t {
  template <class U>
  constexpr const __ignore_t& operator=(U&&) const noexcept {
    return *this;
  }
};
inline constexpr __ignore_t ignore{};

template <class F, class Tuple, unsigned long... I>
constexpr decltype(auto) __apply(F&& f, Tuple&& t, integer_sequence<unsigned long, I...>) {
  if constexpr (is_member_pointer_v<remove_cvref_t<F>>) {
    std::__builtin_unsupported("メンバへのポインタを呼び出す std::apply");
    return 0;
  } else {
    return std::forward<F>(f)(get<I>(std::forward<Tuple>(t))...);
  }
}
template <class F, class Tuple>
constexpr decltype(auto) apply(F&& f, Tuple&& t) {
  return __apply(std::forward<F>(f), std::forward<Tuple>(t), make_index_sequence<tuple_size_v<remove_reference_t<Tuple>>>());
}
template <class T, class Tuple, unsigned long... I>
constexpr T __make_from(Tuple&& t, integer_sequence<unsigned long, I...>) {
  return T(get<I>(std::forward<Tuple>(t))...);
}
template <class T, class Tuple>
constexpr T make_from_tuple(Tuple&& t) {
  return __make_from<T>(std::forward<Tuple>(t), make_index_sequence<tuple_size_v<remove_reference_t<Tuple>>>());
}

template <class... Tuples>
struct __concatenated;
template <>
struct __concatenated<> {
  using type = tuple<>;
};
template <class... T>
struct __concatenated<tuple<T...>> {
  using type = tuple<T...>;
};
template <class... T, class... U, class... Rest>
struct __concatenated<tuple<T...>, tuple<U...>, Rest...> : __concatenated<tuple<T..., U...>, Rest...> {};

template <class Tuple, unsigned long... I>
constexpr auto __element_references(Tuple&& t, integer_sequence<unsigned long, I...>) {
  return forward_as_tuple(get<I>(std::forward<Tuple>(t))...);
}
template <class... T, class... U, unsigned long... I, unsigned long... J>
constexpr tuple<T..., U...> __concatenate_two(tuple<T...>&& a, tuple<U...>&& b, integer_sequence<unsigned long, I...>,
                                              integer_sequence<unsigned long, J...>) {
  return tuple<T..., U...>(get<I>(std::move(a))..., get<J>(std::move(b))...);
}
constexpr tuple<> __concatenate_references() { return tuple<>(); }
template <class A>
constexpr A __concatenate_references(A&& a) {
  return std::move(a);
}
template <class A, class B, class... Rest>
constexpr auto __concatenate_references(A&& a, B&& b, Rest&&... rest) {
  return __concatenate_references(
      __concatenate_two(std::move(a), std::move(b), make_index_sequence<tuple_size_v<A>>(),
                        make_index_sequence<tuple_size_v<B>>()),
      std::move(rest)...);
}
// The arguments' elements are gathered as references and moved or copied once, into the result, as their tuples'
// value categories say.
template <class... Tuples>
constexpr typename __concatenated<remove_cvref_t<Tuples>...>::type tuple_cat(Tuples&&... tuples) {
  return make_from_tuple<typename __concatenated<remove_cvref_t<Tuples>...>::type>(__concatenate_references(
      __element_references(std::forward<Tuples>(tuples), make_index_sequence<tuple_size_v<remove_cvref_t<Tuples>>>())...));
}

// The elements compare through casts to each tuple's first leaf and to the tuple of the rest, since get<I> and
// __first() are calls, each an operation of the program's budget, and sorting compares often.
constexpr bool __tuple_equal(const tuple<>&, const tuple<>&) { return true; }
template <class H, class... R, class UH, class... UR>
constexpr bool __tuple_equal(const tuple<H, R...>& a, const tuple<UH, UR...>& b) {
  if (!(static_cast<const __first_leaf<H, R...>&>(a).__head == static_cast<const __first_leaf<UH, UR...>&>(b).__head))
    return false;
  if constexpr (sizeof...(R) == 0) return true;
  else return __tuple_equal(static_cast<const tuple<R...>&>(a), static_cast<const tuple<UR...>&>(b));
}
constexpr bool __tuple_less(const tuple<>&, const tuple<>&) { return false; }
template <class H, class... R, class UH, class... UR>
constexpr bool __tuple_less(const tuple<H, R...>& a, const tuple<UH, UR...>& b) {
  const H& x = static_cast<const __first_leaf<H, R...>&>(a).__head;
  const UH& y = static_cast<const __first_leaf<UH, UR...>&>(b).__head;
  if (x < y) return true;
  if (y < x) return false;
  if constexpr (sizeof...(R) == 0) return false;
  else return __tuple_less(static_cast<const tuple<R...>&>(a), static_cast<const tuple<UR...>&>(b));
}

template <class... T, class... U>
  requires(sizeof...(T) == sizeof...(U))
constexpr bool operator==(const tuple<T...>& a, const tuple<U...>& b) {
  return __tuple_equal(a, b);
}
template <class... T, class... U>
  requires(sizeof...(T) == sizeof...(U))
constexpr bool operator!=(const tuple<T...>& a, const tuple<U...>& b) {
  return !(a == b);
}
template <class... T, class... U>
  requires(sizeof...(T) == sizeof...(U))
constexpr bool operator<(const tuple<T...>& a, const tuple<U...>& b) {
  return __tuple_less(a, b);
}
template <class... T, class... U>
  requires(sizeof...(T) == sizeof...(U))
constexpr bool operator>(const tuple<T...>& a, const tuple<U...>& b) {
  return b < a;
}
template <class... T, class... U>
  requires(sizeof...(T) == sizeof...(U))
constexpr bool operator<=(const tuple<T...>& a, const tuple<U...>& b) {
  return !(b < a);
}
template <class... T, class... U>
  requires(sizeof...(T) == sizeof...(U))
constexpr bool operator>=(const tuple<T...>& a, const tuple<U...>& b) {
  return !(a < b);
}
template <class... T>
void swap(tuple<T...>& a, tuple<T...>& b) {
  a.swap(b);
}
`,
};
