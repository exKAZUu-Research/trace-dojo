import type { LibrarySource } from '../librarySources';
import { TYPE_TRAITS } from './typeTraits';

/**
 * `std::views::filter` and `std::views::transform`. As in libc++, a pipeline reads its range only while it is
 * iterated, and a filter remembers its first element, which decides when a program's functions run.
 */
export const VIEWS: LibrarySource = {
  names: ['views'],
  uses: [TYPE_TRAITS],
  source: String.raw`
namespace views {
struct __view_base {};

template <class Range>
class __ref_view : public __view_base {
  Range* __range;

public:
  explicit __ref_view(Range& range) : __range(&range) {}
  auto begin() const { return std::begin(*__range); }
  auto end() const { return std::end(*__range); }
};

template <class Range>
class __owning_view : public __view_base {
  Range __range;

public:
  explicit __owning_view(Range&& range) : __range(std::move(range)) {}
  auto begin() { return std::begin(__range); }
  auto end() { return std::end(__range); }
  auto begin() const { return std::begin(__range); }
  auto end() const { return std::end(__range); }
};

template <class Range>
auto __all(Range&& range) {
  if constexpr (is_base_of_v<__view_base, remove_cvref_t<Range>>)
    return remove_cvref_t<Range>(std::forward<Range>(range));
  else if constexpr (is_lvalue_reference_v<Range>)
    return __ref_view<remove_reference_t<Range>>(range);
  else
    return __owning_view<remove_cvref_t<Range>>(std::move(range));
}

template <class It, class Function>
class __filter_iterator {
  It __current;
  It __end;
  Function* __function;

public:
  using value_type = remove_cvref_t<decltype(*__current)>;
  using difference_type = long;

  __filter_iterator(It current, It end, Function* function) : __current(current), __end(end), __function(function) {}
  decltype(auto) operator*() const { return *__current; }
  auto operator->() const { return __current; }
  __filter_iterator& operator++() {
    do {
      ++__current;
    } while (__current != __end && !std::invoke(*__function, *__current));
    return *this;
  }
  __filter_iterator operator++(int) {
    __filter_iterator old(*this);
    ++*this;
    return old;
  }
  __filter_iterator& operator--() {
    do {
      --__current;
    } while (!std::invoke(*__function, *__current));
    return *this;
  }
  __filter_iterator operator--(int) {
    __filter_iterator old(*this);
    --*this;
    return old;
  }
  bool operator==(const __filter_iterator& other) const { return __current == other.__current; }
};

template <class View, class Function>
class __filter_view : public __view_base {
  using __iterator = decltype(declval<View&>().begin());
  View __base;
  Function __function;
  long __first = -1;

public:
  __filter_view(View base, Function function) : __base(std::move(base)), __function(std::move(function)) {}
  auto begin() {
    auto current = __base.begin();
    auto end = __base.end();
    if (__first < 0) {
      __first = 0;
      for (; current != end && !std::invoke(__function, *current); ++current) ++__first;
    } else {
      for (long i = 0; i < __first; ++i) ++current;
    }
    return __filter_iterator<__iterator, Function>(current, end, &__function);
  }
  auto end() { return __filter_iterator<__iterator, Function>(__base.end(), __base.end(), &__function); }
  bool empty() { return begin() == end(); }
  explicit operator bool() { return !empty(); }
  decltype(auto) front() { return *begin(); }
  decltype(auto) back() { return *--end(); }
};

template <class It, class Function>
class __transform_iterator {
  It __current;
  const Function* __function;

public:
  using value_type = remove_cvref_t<decltype(std::invoke(*__function, *__current))>;
  using difference_type = long;

  __transform_iterator(It current, const Function* function) : __current(current), __function(function) {}
  decltype(auto) operator*() const { return std::invoke(*__function, *__current); }
  decltype(auto) operator[](long n) const { return std::invoke(*__function, __current[n]); }
  __transform_iterator& operator++() {
    ++__current;
    return *this;
  }
  __transform_iterator operator++(int) {
    __transform_iterator old(*this);
    ++__current;
    return old;
  }
  __transform_iterator& operator--() {
    --__current;
    return *this;
  }
  __transform_iterator operator--(int) {
    __transform_iterator old(*this);
    --__current;
    return old;
  }
  __transform_iterator& operator+=(long n) {
    __current += n;
    return *this;
  }
  __transform_iterator& operator-=(long n) {
    __current -= n;
    return *this;
  }
  __transform_iterator operator+(long n) const { return __transform_iterator(__current + n, __function); }
  __transform_iterator operator-(long n) const { return __transform_iterator(__current - n, __function); }
  long operator-(const __transform_iterator& other) const { return __current - other.__current; }
  bool operator==(const __transform_iterator& other) const { return __current == other.__current; }
};

template <class View, class Function>
class __transform_view : public __view_base {
  View __base;
  Function __function;

public:
  __transform_view(View base, Function function) : __base(std::move(base)), __function(std::move(function)) {}
  auto begin() { return __transform_iterator<decltype(__base.begin()), Function>(__base.begin(), &__function); }
  auto end() { return __transform_iterator<decltype(__base.begin()), Function>(__base.end(), &__function); }
  auto begin() const { return __transform_iterator<decltype(__base.begin()), Function>(__base.begin(), &__function); }
  auto end() const { return __transform_iterator<decltype(__base.begin()), Function>(__base.end(), &__function); }
  unsigned long size() { return end() - begin(); }
  unsigned long size() const { return end() - begin(); }
  bool empty() { return begin() == end(); }
  explicit operator bool() { return !empty(); }
  decltype(auto) operator[](long n) { return begin()[n]; }
  decltype(auto) front() { return *begin(); }
  decltype(auto) back() { return *--end(); }
};

struct __adaptor_base {};
${['filter', 'transform']
  .map(
    (name) => `
template <class Function>
struct __${name}_adaptor : __adaptor_base {
  Function __function;
  explicit __${name}_adaptor(Function function) : __function(std::move(function)) {}
  template <class Range>
  auto operator()(Range&& range) const {
    auto base = views::__all(std::forward<Range>(range));
    return __${name}_view<decltype(base), Function>(std::move(base), __function);
  }
};
struct __${name}_function {
  template <class Function>
  auto operator()(Function function) const { return __${name}_adaptor<Function>(std::move(function)); }
  template <class Range, class Function>
  auto operator()(Range&& range, Function function) const {
    return __${name}_adaptor<Function>(std::move(function))(std::forward<Range>(range));
  }
};
inline constexpr __${name}_function ${name}{};
`
  )
  .join('')}
// Two adaptors make one that applies the first and then the second.
template <class First, class Second>
struct __composed_adaptor : __adaptor_base {
  First __first;
  Second __second;
  __composed_adaptor(First first, Second second) : __first(std::move(first)), __second(std::move(second)) {}
  template <class Range>
  auto operator()(Range&& range) const { return __second(__first(std::forward<Range>(range))); }
};

template <class Range, class Adaptor>
  requires is_base_of_v<__adaptor_base, remove_cvref_t<Adaptor>>
auto operator|(Range&& range, Adaptor&& adaptor) {
  if constexpr (is_base_of_v<__adaptor_base, remove_cvref_t<Range>>)
    return __composed_adaptor<remove_cvref_t<Range>, remove_cvref_t<Adaptor>>(range, adaptor);
  else
    return adaptor(std::forward<Range>(range));
}
}
`,
};
