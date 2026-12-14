import type { LibrarySource } from '../librarySources';
import { HASH } from './hash';
import { TYPE_TRAITS } from './typeTraits';

/**
 * The operators that compare an optional with `nullopt` or a value, where an empty optional orders as `false` and a
 * value as `true` (C++20 [optional.nullops], [optional.comp.with.t]). `<=>` takes the optional first only, as the
 * compiler rewrites `value <=> optional`.
 */
const COMPARISONS = ['==', '!=', '<', '<=', '>', '>='];

export const OPTIONAL: LibrarySource = {
  names: ['optional', 'nullopt_t', 'nullopt', 'make_optional'],
  uses: [TYPE_TRAITS, HASH],
  source: String.raw`
struct nullopt_t {
  explicit constexpr nullopt_t(int) {}
};
inline constexpr nullopt_t nullopt{0};

template <class T>
union __optional_storage {
  char __null;
  T __value;
  constexpr __optional_storage() : __null() {}
  ~__optional_storage() {}
};

template <class T>
class optional;

template <class T, class U>
inline constexpr bool __converts_from_optional =
    is_constructible_v<T, optional<U>&> || is_constructible_v<T, const optional<U>&> ||
    is_constructible_v<T, optional<U>&&> || is_constructible_v<T, const optional<U>&&> ||
    is_convertible_v<optional<U>&, T> || is_convertible_v<const optional<U>&, T> ||
    is_convertible_v<optional<U>&&, T> || is_convertible_v<const optional<U>&&, T>;

template <class T>
class optional {
  __optional_storage<T> __storage;
  bool __engaged = false;

public:
  using value_type = T;

  constexpr optional() noexcept {}
  constexpr optional(nullopt_t) noexcept {}
  optional(const optional& other) {
    if (other.__engaged) __construct(other.__storage.__value);
  }
  optional(optional&& other) noexcept(__is_nothrow_move_constructible(T)) {
    if (other.__engaged) __construct(std::move(other.__storage.__value));
  }
  template <class U = T>
    requires(!is_same_v<remove_cvref_t<U>, optional> && !is_same_v<remove_cvref_t<U>, nullopt_t> &&
             is_constructible_v<T, U &&>)
  explicit(!is_convertible_v<U&&, T>) optional(U&& value) {
    __construct(std::forward<U>(value));
  }
  template <class U>
    requires(!is_same_v<T, U> && is_constructible_v<T, const U&> &&
             (is_same_v<remove_cv_t<T>, bool> || !__converts_from_optional<T, U>))
  explicit(!is_convertible_v<const U&, T>) optional(const optional<U>& other) {
    if (other.has_value()) __construct(*other);
  }
  template <class U>
    requires(!is_same_v<T, U> && is_constructible_v<T, U &&> &&
             (is_same_v<remove_cv_t<T>, bool> || !__converts_from_optional<T, U>))
  explicit(!is_convertible_v<U&&, T>) optional(optional<U>&& other) {
    if (other.has_value()) __construct(std::move(*other));
  }
  ~optional() { reset(); }

  optional& operator=(nullopt_t) noexcept {
    reset();
    return *this;
  }
  optional& operator=(const optional& other) {
    if (this == &other) return *this;
    if (!other.__engaged) reset();
    else if (__engaged) __storage.__value = other.__storage.__value;
    else __construct(other.__storage.__value);
    return *this;
  }
  optional& operator=(optional&& other) {
    if (!other.__engaged) reset();
    else if (__engaged) __storage.__value = std::move(other.__storage.__value);
    else __construct(std::move(other.__storage.__value));
    return *this;
  }
  template <class U = T>
    requires(!is_same_v<remove_cvref_t<U>, optional> && is_constructible_v<T, U &&> && is_assignable_v<T&, U &&> &&
             (!is_scalar_v<T> || !is_same_v<decay_t<U>, T>))
  optional& operator=(U&& value) {
    if (__engaged) __storage.__value = std::forward<U>(value);
    else __construct(std::forward<U>(value));
    return *this;
  }
  template <class U>
    requires(!is_same_v<T, U> && is_constructible_v<T, const U&> && is_assignable_v<T&, const U&> &&
             !__converts_from_optional<T, U> && !is_assignable_v<T&, optional<U>&> &&
             !is_assignable_v<T&, const optional<U>&>)
  optional& operator=(const optional<U>& other) {
    if (!other.has_value()) reset();
    else if (__engaged) __storage.__value = *other;
    else __construct(*other);
    return *this;
  }
  template <class U>
    requires(!is_same_v<T, U> && is_constructible_v<T, U &&> && is_assignable_v<T&, U &&> &&
             !__converts_from_optional<T, U> && !is_assignable_v<T&, optional<U>&&> &&
             !is_assignable_v<T&, const optional<U>&&>)
  optional& operator=(optional<U>&& other) {
    if (!other.has_value()) reset();
    else if (__engaged) __storage.__value = std::move(*other);
    else __construct(std::move(*other));
    return *this;
  }

  template <class... Args>
  T& emplace(Args&&... args) {
    reset();
    __construct(std::forward<Args>(args)...);
    return __storage.__value;
  }
  void reset() noexcept {
    if (__engaged) {
      __storage.__value.~T();
      __engaged = false;
    }
  }
  void swap(optional& other) {
    if (__engaged && other.__engaged) {
      using std::swap;
      swap(__storage.__value, other.__storage.__value);
    } else if (__engaged) {
      other.__construct(std::move(__storage.__value));
      reset();
    } else if (other.__engaged) {
      __construct(std::move(other.__storage.__value));
      other.reset();
    }
  }

  constexpr bool has_value() const noexcept { return __engaged; }
  constexpr explicit operator bool() const noexcept { return __engaged; }

  T& value() & {
    if (!__engaged) throw std::bad_optional_access();
    return __storage.__value;
  }
  const T& value() const& {
    if (!__engaged) throw std::bad_optional_access();
    return __storage.__value;
  }
  T&& value() && {
    if (!__engaged) throw std::bad_optional_access();
    return std::move(__storage.__value);
  }
  template <class U = remove_cv_t<T>>
  T value_or(U&& fallback) const& {
    return __engaged ? __storage.__value : static_cast<T>(std::forward<U>(fallback));
  }
  template <class U = remove_cv_t<T>>
  T value_or(U&& fallback) && {
    return __engaged ? std::move(__storage.__value) : static_cast<T>(std::forward<U>(fallback));
  }

  T& operator*() & {
    if (!__engaged) __empty();
    return __storage.__value;
  }
  const T& operator*() const& {
    if (!__engaged) __empty();
    return __storage.__value;
  }
  T&& operator*() && {
    if (!__engaged) __empty();
    return std::move(__storage.__value);
  }
  T* operator->() {
    if (!__engaged) __empty();
    return &__storage.__value;
  }
  const T* operator->() const {
    if (!__engaged) __empty();
    return &__storage.__value;
  }

private:
  static void __empty() { std::__builtin_undefined("値の入っていない std::optional の中身を読み書きしました。"); }
  template <class... Args>
  void __construct(Args&&... args) {
    new (&__storage.__value) T(std::forward<Args>(args)...);
    __engaged = true;
  }
};

template <class T>
optional(T) -> optional<T>;

template <class T>
optional<decay_t<T>> make_optional(T&& value) {
  return optional<decay_t<T>>(std::forward<T>(value));
}
template <class T, class... Args>
optional<T> make_optional(Args&&... args) {
  optional<T> made;
  made.emplace(std::forward<Args>(args)...);
  return made;
}

template <class T> inline constexpr bool __is_optional = false;
template <class T> inline constexpr bool __is_optional<optional<T>> = true;

template <class T, class U>
bool operator==(const optional<T>& a, const optional<U>& b) {
  if (a.has_value() != b.has_value()) return false;
  return !a.has_value() || *a == *b;
}
template <class T, class U>
bool operator!=(const optional<T>& a, const optional<U>& b) { return !(a == b); }
template <class T, class U>
bool operator<(const optional<T>& a, const optional<U>& b) {
  if (!b.has_value()) return false;
  return !a.has_value() || *a < *b;
}
template <class T, class U>
bool operator>(const optional<T>& a, const optional<U>& b) { return b < a; }
template <class T, class U>
bool operator<=(const optional<T>& a, const optional<U>& b) { return !(b < a); }
template <class T, class U>
bool operator>=(const optional<T>& a, const optional<U>& b) { return !(a < b); }

template <class T>
std::strong_ordering operator<=>(const optional<T>& a, nullopt_t) noexcept { return a.has_value() <=> false; }
template <class T, class U>
  requires(!__is_optional<U> && requires(const T& t, const U& u) { t <=> u; })
decltype(declval<const T&>() <=> declval<const U&>()) operator<=>(const optional<T>& a, const U& b) {
  if (a.has_value()) return *a <=> b;
  return std::strong_ordering::less;
}

${COMPARISONS.map(
  (op) => `template <class T>
bool operator${op}(const optional<T>& a, nullopt_t) noexcept { return a.has_value() ${op} false; }
template <class T>
bool operator${op}(nullopt_t, const optional<T>& b) noexcept { return false ${op} b.has_value(); }
template <class T, class U>
  requires(!__is_optional<U> && requires(const T& t, const U& u) { t ${op} u; })
bool operator${op}(const optional<T>& a, const U& b) { return a.has_value() ? *a ${op} b : false ${op} true; }
template <class T, class U>
  requires(!__is_optional<U> && requires(const U& u, const T& t) { u ${op} t; })
bool operator${op}(const U& a, const optional<T>& b) { return b.has_value() ? a ${op} *b : true ${op} false; }
`
).join('')}
template <class T>
void swap(optional<T>& a, optional<T>& b) { a.swap(b); }
template <class T>
struct hash<optional<T>> {
  unsigned long operator()(const optional<T>& o) const { return o ? hash<remove_const_t<T>>{}(*o) : 0; }
};
`,
};
