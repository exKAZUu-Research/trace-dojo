import type { LibrarySource } from '../librarySources';
import { TYPE_TRAITS } from './typeTraits';

/** The operators of two operands besides `*` and `/` of two complex numbers, as the compound assignments do them. */
const ARITHMETIC = ['+', '-', '*', '/']
  .map(
    (op) => `
template <class T>
constexpr complex<T> operator${op}(const complex<T>& a, const complex<T>& b) {
  complex<T> result(a);
  result ${op}= b;
  return result;
}
template <class T>
constexpr complex<T> operator${op}(const complex<T>& a, const T& b) {
  complex<T> result(a);
  result ${op}= b;
  return result;
}`
  )
  .join('\n');

/**
 * `<complex>` but for its literals. The results are computed in the steps of libc++, whose roundings programs print:
 * the products of a multiplication are rounded before they are added, and the other sums of products are contracted.
 */
export const COMPLEX: LibrarySource = {
  names: ['complex', 'real', 'imag', 'arg', 'norm', 'conj', 'proj', 'polar'],
  uses: [TYPE_TRAITS],
  source: String.raw`
template <class T, class U>
inline constexpr bool __narrows_complex =
    (is_same_v<T, float> && !is_same_v<U, float>) || (is_same_v<T, double> && is_same_v<U, long double>);

template <class T>
class complex {
  T __re;
  T __im;

public:
  using value_type = T;

  constexpr complex(T re = T(), T im = T()) : __re(re), __im(im) {}
  template <class U>
    requires(!is_same_v<T, U>)
  explicit(__narrows_complex<T, U>) constexpr complex(const complex<U>& other)
      : __re(static_cast<T>(other.real())), __im(static_cast<T>(other.imag())) {}

  constexpr T real() const { return __re; }
  constexpr T imag() const { return __im; }
  constexpr void real(T value) { __re = value; }
  constexpr void imag(T value) { __im = value; }

  constexpr complex& operator=(const complex& other) = default;
  constexpr complex& operator=(T value) {
    __re = value;
    __im = T();
    return *this;
  }
  constexpr complex& operator+=(T value) {
    __re += value;
    return *this;
  }
  constexpr complex& operator-=(T value) {
    __re -= value;
    return *this;
  }
  constexpr complex& operator*=(T value) {
    __re *= value;
    __im *= value;
    return *this;
  }
  constexpr complex& operator/=(T value) {
    __re /= value;
    __im /= value;
    return *this;
  }
  template <class U>
    requires(!is_same_v<T, U>)
  constexpr complex& operator=(const complex<U>& other) {
    __re = static_cast<T>(other.real());
    __im = static_cast<T>(other.imag());
    return *this;
  }
  template <class U>
  constexpr complex& operator+=(const complex<U>& other) {
    __re += other.real();
    __im += other.imag();
    return *this;
  }
  template <class U>
  constexpr complex& operator-=(const complex<U>& other) {
    __re -= other.real();
    __im -= other.imag();
    return *this;
  }
  template <class U>
  constexpr complex& operator*=(const complex<U>& other) {
    T a = __re, b = __im, c = static_cast<T>(other.real()), d = static_cast<T>(other.imag());
    T ac = a * c, bd = b * d, ad = a * d, bc = b * c;
    __re = ac - bd;
    __im = ad + bc;
    if constexpr (is_floating_point_v<T>) {
      if (std::isnan(__re) && std::isnan(__im)) __recover_product(a, b, c, d);
    }
    return *this;
  }
  template <class U>
  constexpr complex& operator/=(const complex<U>& other) {
    T a = __re, b = __im, c = static_cast<T>(other.real()), d = static_cast<T>(other.imag());
    if constexpr (is_floating_point_v<T>) {
      // The divisor is scaled near 1 so that its square neither overflows nor vanishes.
      T scale = std::logb(std::fmax(std::fabs(c), std::fabs(d)));
      T factor = std::fabs(scale) < T(1000) ? std::exp2(-scale) : T(1);
      c *= factor;
      d *= factor;
      T denominator = c * c + d * d;
      __re = (a * c + b * d) / denominator * factor;
      __im = (b * c - a * d) / denominator * factor;
      if (std::isnan(__re) && std::isnan(__im)) __recover_quotient(a, b, c, d, denominator, scale);
    } else {
      T denominator = c * c + d * d;
      __re = (a * c + b * d) / denominator;
      __im = (b * c - a * d) / denominator;
    }
    return *this;
  }

private:
  static T __box(T value) { return std::copysign(std::isinf(value) ? T(1) : T(0), value); }
  static T __unnan(T value) { return std::isnan(value) ? std::copysign(T(0), value) : value; }

  /** An infinite factor makes the product infinite even when its parts come out as NaN (C11 [G.5.1]). */
  void __recover_product(T a, T b, T c, T d) {
    bool recalculates = false;
    if (std::isinf(a) || std::isinf(b)) {
      a = __box(a);
      b = __box(b);
      c = __unnan(c);
      d = __unnan(d);
      recalculates = true;
    }
    if (std::isinf(c) || std::isinf(d)) {
      c = __box(c);
      d = __box(d);
      a = __unnan(a);
      b = __unnan(b);
      recalculates = true;
    }
    if (!recalculates) return;
    __re = T(INFINITY) * (a * c - b * d);
    __im = T(INFINITY) * (a * d + b * c);
  }
  void __recover_quotient(T a, T b, T c, T d, T denominator, T scale) {
    if (denominator == T(0) && (!std::isnan(a) || !std::isnan(b))) {
      __re = std::copysign(T(INFINITY), c) * a;
      __im = std::copysign(T(INFINITY), c) * b;
    } else if ((std::isinf(a) || std::isinf(b)) && std::isfinite(c) && std::isfinite(d)) {
      a = __box(a);
      b = __box(b);
      __re = T(INFINITY) * (a * c + b * d);
      __im = T(INFINITY) * (b * c - a * d);
    } else if (std::isinf(scale) && scale > T(0) && std::isfinite(a) && std::isfinite(b)) {
      c = __box(c);
      d = __box(d);
      __re = T(0) * (a * c + b * d);
      __im = T(0) * (b * c - a * d);
    }
  }
};

${ARITHMETIC}
template <class T>
constexpr complex<T> operator+(const T& a, const complex<T>& b) {
  complex<T> result(b);
  result += a;
  return result;
}
template <class T>
constexpr complex<T> operator-(const T& a, const complex<T>& b) {
  complex<T> result(-b);
  result += a;
  return result;
}
template <class T>
constexpr complex<T> operator*(const T& a, const complex<T>& b) {
  complex<T> result(b);
  result *= a;
  return result;
}
template <class T>
constexpr complex<T> operator/(const T& a, const complex<T>& b) {
  complex<T> result(a);
  result /= b;
  return result;
}
template <class T>
constexpr complex<T> operator+(const complex<T>& value) { return value; }
template <class T>
constexpr complex<T> operator-(const complex<T>& value) { return complex<T>(-value.real(), -value.imag()); }
template <class T>
constexpr bool operator==(const complex<T>& a, const complex<T>& b) {
  return a.real() == b.real() && a.imag() == b.imag();
}
template <class T>
constexpr bool operator==(const complex<T>& a, const T& b) { return a.real() == b && a.imag() == T(); }

template <class T>
constexpr T real(const complex<T>& value) { return value.real(); }
template <class T>
constexpr T imag(const complex<T>& value) { return value.imag(); }
template <class T>
T abs(const complex<T>& value) { return std::hypot(value.real(), value.imag()); }
template <class T>
T arg(const complex<T>& value) { return std::atan2(value.imag(), value.real()); }
template <class T>
constexpr T norm(const complex<T>& value) {
  if constexpr (is_floating_point_v<T>) {
    if (std::isinf(value.real())) return std::fabs(value.real());
    if (std::isinf(value.imag())) return std::fabs(value.imag());
  }
  return value.real() * value.real() + value.imag() * value.imag();
}
template <class T>
constexpr complex<T> conj(const complex<T>& value) { return complex<T>(value.real(), -value.imag()); }
template <class T>
complex<T> proj(const complex<T>& value) {
  if (std::isinf(value.real()) || std::isinf(value.imag()))
    return complex<T>(T(INFINITY), std::copysign(T(0), value.imag()));
  return value;
}

// A real argument is a complex number without an imaginary part, an integer one being a double.
template <class T>
  requires is_arithmetic_v<T>
using __real_part = conditional_t<is_integral_v<T>, double, T>;
template <class T>
  requires is_arithmetic_v<T>
constexpr __real_part<T> real(T value) { return value; }
template <class T>
  requires is_arithmetic_v<T>
constexpr __real_part<T> imag(T) { return 0; }
template <class T>
  requires is_arithmetic_v<T>
__real_part<T> arg(T value) { return std::arg(complex<__real_part<T>>(value)); }
template <class T>
  requires is_arithmetic_v<T>
constexpr __real_part<T> norm(T value) { return static_cast<__real_part<T>>(value) * value; }
template <class T>
  requires is_arithmetic_v<T>
constexpr complex<__real_part<T>> conj(T value) { return complex<__real_part<T>>(value); }
template <class T>
  requires is_arithmetic_v<T>
complex<__real_part<T>> proj(T value) { return std::proj(complex<__real_part<T>>(value)); }

template <class T>
complex<T> polar(const T& rho, const T& theta = T()) {
  if (std::isnan(rho) || std::signbit(rho)) return complex<T>(T(NAN), T(NAN));
  if (std::isnan(theta)) return std::isinf(rho) ? complex<T>(rho, theta) : complex<T>(theta, theta);
  if (std::isinf(theta)) return std::isinf(rho) ? complex<T>(rho, T(NAN)) : complex<T>(T(NAN), T(NAN));
  T x = rho * std::cos(theta);
  T y = rho * std::sin(theta);
  return complex<T>(std::isnan(x) ? T(0) : x, std::isnan(y) ? T(0) : y);
}

template <class T>
complex<T> exp(const complex<T>& value) {
  T angle = value.imag();
  if (angle == T(0)) return complex<T>(std::exp(value.real()), std::copysign(T(0), angle));
  if (std::isinf(value.real()) && !std::isfinite(angle)) {
    if (value.real() > T(0)) return complex<T>(value.real(), T(NAN));
    angle = T(1);
  }
  T radius = std::exp(value.real());
  return complex<T>(radius * std::cos(angle), radius * std::sin(angle));
}
template <class T>
complex<T> log(const complex<T>& value) { return complex<T>(std::log(std::abs(value)), std::arg(value)); }
template <class T>
complex<T> log10(const complex<T>& value) { return std::log(value) / std::log(T(10)); }
template <class T>
complex<T> sqrt(const complex<T>& value) {
  if (std::isinf(value.imag())) return complex<T>(T(INFINITY), value.imag());
  if (std::isinf(value.real())) {
    T other = std::isnan(value.imag()) ? value.imag() : T(0);
    if (value.real() > T(0))
      return complex<T>(value.real(), std::isnan(other) ? other : std::copysign(T(0), value.imag()));
    return complex<T>(other, std::copysign(value.real(), value.imag()));
  }
  return std::polar(std::sqrt(std::abs(value)), std::arg(value) / T(2));
}

template <class T, class U>
using __wider = conditional_t<is_same_v<T, float> && is_same_v<U, float>, float,
                              conditional_t<is_same_v<T, long double> || is_same_v<U, long double>, long double, double>>;
template <class T, class U>
complex<__wider<T, U>> pow(const complex<T>& base, const complex<U>& exponent) {
  using Result = complex<__wider<T, U>>;
  return std::exp(Result(exponent) * std::log(Result(base)));
}
template <class T, class U>
  requires is_arithmetic_v<U>
complex<__wider<T, U>> pow(const complex<T>& base, const U& exponent) {
  return std::pow(complex<__wider<T, U>>(base), complex<__wider<T, U>>(exponent));
}
template <class T, class U>
  requires is_arithmetic_v<T>
complex<__wider<T, U>> pow(const T& base, const complex<U>& exponent) {
  return std::pow(complex<__wider<T, U>>(base), complex<__wider<T, U>>(exponent));
}

template <class T>
void __require_finite(const complex<T>& value, const char* function) {
  if (!std::isfinite(value.real()) || !std::isfinite(value.imag())) std::__builtin_unsupported(function);
}
template <class T>
complex<T> sinh(const complex<T>& value) {
  std::__require_finite(value, "無限大や NaN を持つ複素数の双曲線関数・三角関数");
  return complex<T>(std::sinh(value.real()) * std::cos(value.imag()), std::cosh(value.real()) * std::sin(value.imag()));
}
template <class T>
complex<T> cosh(const complex<T>& value) {
  std::__require_finite(value, "無限大や NaN を持つ複素数の双曲線関数・三角関数");
  if (value.real() == T(0) && value.imag() == T(0)) return complex<T>(T(1), value.imag());
  return complex<T>(std::cosh(value.real()) * std::cos(value.imag()), std::sinh(value.real()) * std::sin(value.imag()));
}
template <class T>
complex<T> tanh(const complex<T>& value) {
  std::__require_finite(value, "無限大や NaN を持つ複素数の双曲線関数・三角関数");
  T real = T(2) * value.real();
  T imag = T(2) * value.imag();
  T denominator = std::cosh(real) + std::cos(imag);
  T numerator = std::sinh(real);
  if (std::isinf(numerator) && std::isinf(denominator))
    return complex<T>(numerator > T(0) ? T(1) : T(-1), imag > T(0) ? T(0) : -T(0));
  return complex<T>(numerator / denominator, std::sin(imag) / denominator);
}
template <class T>
complex<T> sin(const complex<T>& value) {
  complex<T> turned = std::sinh(complex<T>(-value.imag(), value.real()));
  return complex<T>(turned.imag(), -turned.real());
}
template <class T>
complex<T> cos(const complex<T>& value) { return std::cosh(complex<T>(-value.imag(), value.real())); }
template <class T>
complex<T> tan(const complex<T>& value) {
  complex<T> turned = std::tanh(complex<T>(-value.imag(), value.real()));
  return complex<T>(turned.imag(), -turned.real());
}

template <class T>
std::ostream& operator<<(std::ostream& os, const complex<T>& value) {
  std::ostringstream text;
  text.flags(os.flags());
  text.precision(os.precision());
  text << '(' << value.real() << ',' << value.imag() << ')';
  return os << text.str();
}
template <class T>
std::istream& operator>>(std::istream& is, complex<T>& value) {
  T re = T(), im = T();
  char mark = 0;
  is >> std::ws;
  if (is.peek() != '(') {
    if (is >> re) value = complex<T>(re);
    return is;
  }
  is.get();
  if (!(is >> re >> std::ws)) return is;
  mark = static_cast<char>(is.peek());
  if (mark == ',') {
    is.get();
    if (!(is >> im >> std::ws)) return is;
    mark = static_cast<char>(is.peek());
  }
  if (mark == ')') {
    is.get();
    value = complex<T>(re, im);
  } else {
    is.setstate(std::ios_base::failbit);
  }
  return is;
}
`,
};
