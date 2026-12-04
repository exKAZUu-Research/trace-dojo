import type { LibrarySource } from '../librarySources';
import { STRING_VIEW } from './stringView';
import { TYPE_TRAITS } from './typeTraits';

/**
 * `std::hash`, which gives libc++'s hashes: an integer's value, a floating-point number's bits, a string's CityHash64,
 * and a pointer's hash of its address.
 */
export const HASH: LibrarySource = {
  names: ['hash'],
  uses: [TYPE_TRAITS, STRING_VIEW],
  source: String.raw`
template <class T,
          bool = is_integral_v<T> || is_enum_v<T> || is_same_v<T, float> || is_same_v<T, double> ||
                 is_same_v<T, long double> || is_same_v<T, std::string> || is_same_v<T, std::string_view> || is_same_v<T, decltype(nullptr)> ||
                 is_pointer_v<T>>
struct __hash_base {
  unsigned long operator()(const T& value) const noexcept {
    if constexpr (is_integral_v<T> || is_enum_v<T>) {
      return static_cast<unsigned long>(value);
    } else if constexpr (is_same_v<T, float>) {
      return std::__builtin_hash_float(value);
    } else if constexpr (is_same_v<T, double> || is_same_v<T, long double>) {
      // long double is double on the reference platform (Apple clang on arm64).
      return std::__builtin_hash_double(static_cast<double>(value));
    } else if constexpr (is_same_v<T, std::string> || is_same_v<T, std::string_view>) {
      return std::__builtin_hash_bytes(value.data(), value.size());
    } else if constexpr (is_same_v<T, decltype(nullptr)>) {
      std::__builtin_unsupported("std::hash<std::nullptr_t>");
      return 0;
    } else {
      return std::__builtin_hash_pointer(value);
    }
  }
};

// A type the library does not hash gets a hash without operator(), which a call reports as clang++ does.
template <class T>
struct __hash_base<T, false> {};

template <class T>
struct hash : __hash_base<T> {};
`,
};
