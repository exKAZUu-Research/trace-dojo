import type { LibrarySource } from '../librarySources';
import { TYPE_TRAITS } from './typeTraits';

/** The iterator category tags and `std::iterator_traits` of `<iterator>`, as libc++ defines them. */
export const ITERATOR_TRAITS: LibrarySource = {
  names: [
    'input_iterator_tag',
    'output_iterator_tag',
    'forward_iterator_tag',
    'bidirectional_iterator_tag',
    'random_access_iterator_tag',
    'contiguous_iterator_tag',
    'iterator_traits',
  ],
  uses: [TYPE_TRAITS],
  source: String.raw`
struct input_iterator_tag {};
struct output_iterator_tag {};
struct forward_iterator_tag : input_iterator_tag {};
struct bidirectional_iterator_tag : forward_iterator_tag {};
struct random_access_iterator_tag : bidirectional_iterator_tag {};
struct contiguous_iterator_tag : random_access_iterator_tag {};

template <class It, class = void>
struct __iterator_pointer {
  using type = void;
};
template <class It>
struct __iterator_pointer<It, void_t<typename It::pointer>> {
  using type = typename It::pointer;
};
template <class It, class = void>
struct __iterator_members {};
template <class It>
struct __iterator_members<It, void_t<typename It::iterator_category, typename It::value_type, typename It::difference_type>> {
  using iterator_category = typename It::iterator_category;
  using value_type = typename It::value_type;
  using difference_type = typename It::difference_type;
  using pointer = typename __iterator_pointer<It>::type;
  using reference = typename It::reference;
};
template <class It>
struct iterator_traits : __iterator_members<It, void> {};
template <class T>
struct iterator_traits<T*> {
  using iterator_category = random_access_iterator_tag;
  using value_type = remove_cv_t<T>;
  using difference_type = long;
  using pointer = T*;
  using reference = T&;
};

// The iterator_category of reverse_iterator and move_iterator, which libc++ declares only when the adapted iterator
// has one, a contiguous iterator's being random_access_iterator_tag.
template <class It, class = void>
struct __adapted_iterator_category {};
template <class It>
struct __adapted_iterator_category<It, void_t<typename iterator_traits<It>::iterator_category>> {
  using __base_category = typename iterator_traits<It>::iterator_category;
  using iterator_category =
      conditional_t<is_base_of_v<random_access_iterator_tag, __base_category>, random_access_iterator_tag, __base_category>;
};
`,
};

/**
 * The stream, insert, and move iterators of `<iterator>`, as libc++ defines them. The streams are `char` streams only,
 * as the wide streams are unavailable.
 */
export const ITERATOR_ADAPTORS: LibrarySource = {
  names: [
    'ostream_iterator',
    'istream_iterator',
    'istreambuf_iterator',
    'insert_iterator',
    'inserter',
    'front_insert_iterator',
    'front_inserter',
    'move_iterator',
    'make_move_iterator',
  ],
  uses: [TYPE_TRAITS, ITERATOR_TRAITS],
  source: String.raw`
template <class T, class CharT = char>
  requires is_same_v<CharT, char>
class ostream_iterator {
  std::ostream* __stream;
  const char* __delimiter;

public:
  using iterator_category = output_iterator_tag;
  using value_type = void;
  using difference_type = long;
  using pointer = void;
  using reference = void;
  using char_type = char;
  using ostream_type = std::ostream;

  ostream_iterator(std::ostream& stream) : __stream(&stream), __delimiter(nullptr) {}
  ostream_iterator(std::ostream& stream, const char* delimiter) : __stream(&stream), __delimiter(delimiter) {}
  ostream_iterator& operator=(const T& value) {
    *__stream << value;
    if (__delimiter) *__stream << __delimiter;
    return *this;
  }
  ostream_iterator& operator*() { return *this; }
  ostream_iterator& operator++() { return *this; }
  ostream_iterator& operator++(int) { return *this; }
};

template <class T, class CharT = char>
  requires is_same_v<CharT, char>
class istream_iterator {
  std::istream* __stream = nullptr;
  T __value{};

public:
  using iterator_category = input_iterator_tag;
  using value_type = T;
  using difference_type = long;
  using pointer = const T*;
  using reference = const T&;
  using char_type = char;
  using istream_type = std::istream;

  constexpr istream_iterator() {}
  istream_iterator(std::istream& stream) : __stream(&stream) {
    if (!(*__stream >> __value)) __stream = nullptr;
  }
  const T& operator*() const { return __value; }
  const T* operator->() const { return &__value; }
  istream_iterator& operator++() {
    if (!(*__stream >> __value)) __stream = nullptr;
    return *this;
  }
  istream_iterator operator++(int) {
    istream_iterator old = *this;
    ++*this;
    return old;
  }
  friend bool operator==(const istream_iterator& a, const istream_iterator& b) { return a.__stream == b.__stream; }
  friend bool operator!=(const istream_iterator& a, const istream_iterator& b) { return a.__stream != b.__stream; }
};

template <class CharT>
  requires is_same_v<CharT, char>
class istreambuf_iterator {
  std::streambuf* __buffer = nullptr;

  class __proxy {
    char __value;

  public:
    explicit __proxy(char value) : __value(value) {}
    char operator*() const { return __value; }
  };

  bool __at_end() const { return !__buffer || std::__builtin_streambuf_sgetc(__buffer) == -1; }

public:
  using iterator_category = input_iterator_tag;
  using value_type = char;
  using difference_type = long long;
  using pointer = char*;
  using reference = char;
  using char_type = char;
  using int_type = int;
  using streambuf_type = std::streambuf;
  using istream_type = std::istream;

  constexpr istreambuf_iterator() {}
  istreambuf_iterator(std::istream& stream) : __buffer(stream.rdbuf()) {}
  istreambuf_iterator(std::streambuf* buffer) : __buffer(buffer) {}
  char operator*() const { return static_cast<char>(std::__builtin_streambuf_sgetc(__buffer)); }
  istreambuf_iterator& operator++() {
    std::__builtin_streambuf_sbumpc(__buffer);
    return *this;
  }
  __proxy operator++(int) { return __proxy(static_cast<char>(std::__builtin_streambuf_sbumpc(__buffer))); }
  bool equal(const istreambuf_iterator& other) const { return __at_end() == other.__at_end(); }
  friend bool operator==(const istreambuf_iterator& a, const istreambuf_iterator& b) { return a.equal(b); }
  friend bool operator!=(const istreambuf_iterator& a, const istreambuf_iterator& b) { return !a.equal(b); }
};

template <class Container>
class insert_iterator {
protected:
  Container* container;
  typename Container::iterator iter;

public:
  using iterator_category = output_iterator_tag;
  using container_type = Container;
  using value_type = void;
  using difference_type = long;
  using pointer = void;
  using reference = void;

  insert_iterator(Container& x, typename Container::iterator i) : container(&x), iter(i) {}
  insert_iterator& operator=(const typename Container::value_type& value) {
    iter = container->insert(iter, value);
    ++iter;
    return *this;
  }
  insert_iterator& operator=(typename Container::value_type&& value) {
    iter = container->insert(iter, std::move(value));
    ++iter;
    return *this;
  }
  insert_iterator& operator*() { return *this; }
  insert_iterator& operator++() { return *this; }
  insert_iterator& operator++(int) { return *this; }
};
template <class Container>
insert_iterator<Container> inserter(Container& x, typename Container::iterator i) {
  return insert_iterator<Container>(x, i);
}

template <class Container>
class front_insert_iterator {
protected:
  Container* container;

public:
  using iterator_category = output_iterator_tag;
  using container_type = Container;
  using value_type = void;
  using difference_type = long;
  using pointer = void;
  using reference = void;

  explicit front_insert_iterator(Container& x) : container(&x) {}
  front_insert_iterator& operator=(const typename Container::value_type& value) {
    container->push_front(value);
    return *this;
  }
  front_insert_iterator& operator=(typename Container::value_type&& value) {
    container->push_front(std::move(value));
    return *this;
  }
  front_insert_iterator& operator*() { return *this; }
  front_insert_iterator& operator++() { return *this; }
  front_insert_iterator operator++(int) { return *this; }
};
template <class Container>
front_insert_iterator<Container> front_inserter(Container& x) {
  return front_insert_iterator<Container>(x);
}

template <class It>
class move_iterator : public __adapted_iterator_category<It> {
  It current;
  using __base_reference = decltype(*declval<It&>());

public:
  using iterator_type = It;
  using value_type = remove_cvref_t<__base_reference>;
  using difference_type = long;
  using pointer = It;
  using reference = conditional_t<is_reference_v<__base_reference>, remove_reference_t<__base_reference>&&,
                                  __base_reference>;

  constexpr move_iterator() : current() {}
  constexpr explicit move_iterator(It it) : current(it) {}
  template <class U>
  constexpr move_iterator(const move_iterator<U>& other) : current(other.base()) {}
  constexpr const It& base() const& { return current; }
  constexpr reference operator*() const { return static_cast<reference>(*current); }
  constexpr reference operator[](difference_type n) const { return static_cast<reference>(current[n]); }
  constexpr move_iterator& operator++() {
    ++current;
    return *this;
  }
  constexpr move_iterator operator++(int) {
    move_iterator old = *this;
    ++current;
    return old;
  }
  constexpr move_iterator& operator--() {
    --current;
    return *this;
  }
  constexpr move_iterator operator--(int) {
    move_iterator old = *this;
    --current;
    return old;
  }
  constexpr move_iterator operator+(difference_type n) const { return move_iterator(current + n); }
  constexpr move_iterator operator-(difference_type n) const { return move_iterator(current - n); }
  constexpr move_iterator& operator+=(difference_type n) {
    current += n;
    return *this;
  }
  constexpr move_iterator& operator-=(difference_type n) {
    current -= n;
    return *this;
  }
};
template <class A, class B>
constexpr bool operator==(const move_iterator<A>& a, const move_iterator<B>& b) {
  return a.base() == b.base();
}
template <class A, class B>
constexpr bool operator!=(const move_iterator<A>& a, const move_iterator<B>& b) {
  return a.base() != b.base();
}
template <class A, class B>
constexpr bool operator<(const move_iterator<A>& a, const move_iterator<B>& b) {
  return a.base() < b.base();
}
template <class A, class B>
constexpr bool operator>(const move_iterator<A>& a, const move_iterator<B>& b) {
  return a.base() > b.base();
}
template <class A, class B>
constexpr bool operator<=(const move_iterator<A>& a, const move_iterator<B>& b) {
  return a.base() <= b.base();
}
template <class A, class B>
constexpr bool operator>=(const move_iterator<A>& a, const move_iterator<B>& b) {
  return a.base() >= b.base();
}
template <class A, class B>
constexpr auto operator-(const move_iterator<A>& a, const move_iterator<B>& b) {
  return a.base() - b.base();
}
template <class It>
constexpr move_iterator<It> operator+(typename move_iterator<It>::difference_type n, const move_iterator<It>& it) {
  return it + n;
}
template <class It>
constexpr move_iterator<It> make_move_iterator(It it) {
  return move_iterator<It>(it);
}
`,
};
