import type { LibrarySource } from '../librarySources';
import { ITERATOR_TRAITS } from './iterator';
import { TYPE_TRAITS } from './typeTraits';

const ERRORS = [
  ['collate', 'The expression contained an invalid collating element name.'],
  ['ctype', 'The expression contained an invalid character class name.'],
  ['escape', 'The expression contained an invalid escaped character, or a trailing escape.'],
  ['backref', 'The expression contained an invalid back reference.'],
  ['brack', 'The expression contained mismatched [ and ].'],
  ['paren', 'The expression contained mismatched ( and ).'],
  ['brace', 'The expression contained mismatched { and }.'],
  ['badbrace', 'The expression contained an invalid range in a {} expression.'],
  ['range', 'The expression contained an invalid character range, such as [b-a] in most encodings.'],
  ['space', 'There was insufficient memory to convert the expression into a finite state machine.'],
  ['badrepeat', 'One of *?+{ was not preceded by a valid regular expression.'],
  ['complexity', 'The complexity of an attempted match against a regular expression exceeded a pre-set level.'],
  [
    'stack',
    'There was insufficient memory to determine whether the regular expression could match the specified character sequence.',
  ],
];

const bitmask = (type: string): string => `
constexpr ${type} operator|(${type} a, ${type} b) { return ${type}(int(a) | int(b)); }
constexpr ${type} operator&(${type} a, ${type} b) { return ${type}(int(a) & int(b)); }
inline ${type}& operator|=(${type}& a, ${type} b) { return a = a | b; }
`;

/** `<regex>` for `char`, whose patterns natives compile and match. */
export const REGEX: LibrarySource = {
  names: [
    'regex_constants',
    'regex_error',
    'basic_regex',
    'regex',
    'sub_match',
    'ssub_match',
    'csub_match',
    'match_results',
    'smatch',
    'cmatch',
    'regex_match',
    'regex_search',
    'regex_replace',
    'regex_iterator',
    'sregex_iterator',
    'cregex_iterator',
    'regex_token_iterator',
    'sregex_token_iterator',
    'cregex_token_iterator',
  ],
  uses: [TYPE_TRAITS, ITERATOR_TRAITS],
  source: String.raw`
namespace regex_constants {
enum syntax_option_type {
  icase = 1, nosubs = 2, optimize = 4, collate = 8, ECMAScript = 0,
  basic = 16, extended = 32, awk = 64, grep = 128, egrep = 256, multiline = 1024
};
enum match_flag_type {
  match_default = 0, format_default = 0, match_not_bol = 1, match_not_eol = 2, match_not_bow = 4, match_not_eow = 8,
  match_any = 16, match_not_null = 32, match_continuous = 64, match_prev_avail = 128, format_sed = 256,
  format_no_copy = 512, format_first_only = 1024
};
enum error_type { ${ERRORS.map(([name], index) => `error_${name} = ${index + 1}`).join(', ')} };
${bitmask('syntax_option_type')}
${bitmask('match_flag_type')}
}

inline const char* __regex_error_message(int code) {
  switch (code) {
    ${ERRORS.map(([, message], index) => `case ${index + 1}: return "${message}";`).join('\n    ')}
    case 14: return "An invalid regex grammar has been requested.";
    case 15: return "An empty regex is not allowed in the POSIX grammar.";
    case 17: return "The parser did not consume the entire regular expression.";
    default: return "Unknown error type";
  }
}
class regex_error : public std::runtime_error {
  regex_constants::error_type __code;

public:
  explicit regex_error(regex_constants::error_type code)
      : std::runtime_error(std::__regex_error_message(code)), __code(code) {}
  regex_constants::error_type code() const { return __code; }
};

template <class CharT>
  requires is_same_v<CharT, char>
class basic_regex {
  std::string __pattern;
  regex_constants::syntax_option_type __flags = regex_constants::ECMAScript;
  int __marks = 0;

public:
  using value_type = char;
  using string_type = std::string;
  using flag_type = regex_constants::syntax_option_type;
  static constexpr flag_type icase = regex_constants::icase;
  static constexpr flag_type nosubs = regex_constants::nosubs;
  static constexpr flag_type optimize = regex_constants::optimize;
  static constexpr flag_type collate = regex_constants::collate;
  static constexpr flag_type ECMAScript = regex_constants::ECMAScript;
  static constexpr flag_type basic = regex_constants::basic;
  static constexpr flag_type extended = regex_constants::extended;
  static constexpr flag_type awk = regex_constants::awk;
  static constexpr flag_type grep = regex_constants::grep;
  static constexpr flag_type egrep = regex_constants::egrep;
  static constexpr flag_type multiline = regex_constants::multiline;

  basic_regex() {}
  explicit basic_regex(const char* pattern, flag_type flags = regex_constants::ECMAScript) { assign(pattern, flags); }
  explicit basic_regex(const std::string& pattern, flag_type flags = regex_constants::ECMAScript) {
    assign(pattern, flags);
  }
  basic_regex& operator=(const char* pattern) { return assign(pattern); }
  basic_regex& operator=(const std::string& pattern) { return assign(pattern); }
  basic_regex& assign(const std::string& pattern, flag_type flags = regex_constants::ECMAScript) {
    int marks = std::__builtin_regex_compile(pattern, flags);
    if (marks < 0) throw regex_error(static_cast<regex_constants::error_type>(-marks));
    __pattern = pattern;
    __flags = flags;
    __marks = marks;
    return *this;
  }
  unsigned mark_count() const { return __flags & regex_constants::nosubs ? 0 : __marks; }
  flag_type flags() const { return __flags; }
  void swap(basic_regex& other) {
    std::swap(__pattern, other.__pattern);
    std::swap(__flags, other.__flags);
    std::swap(__marks, other.__marks);
  }

  // Fills the ends of the match and its groups, telling whether there is a match.
  bool __run(const std::string& text, long start, bool whole, regex_constants::match_flag_type flags,
             std::vector<long>& spans) const {
    int unsupported = flags & ~(regex_constants::match_continuous | regex_constants::format_no_copy |
                                regex_constants::format_first_only | regex_constants::match_any);
    if (unsupported != 0) std::__builtin_unsupported("正規表現の match_continuous と match_any 以外の照合の指定");
    spans.assign(2 * (__marks + 1), -1L);
    if (!std::__builtin_regex_match(__pattern, __flags, text, start, whole,
                                    (flags & regex_constants::match_continuous) != 0, spans.data()))
      return false;
    spans.resize(2 * (mark_count() + 1));
    return true;
  }
};
using regex = basic_regex<char>;

template <class It>
class sub_match {
public:
  using iterator = It;
  using value_type = char;
  using difference_type = long;
  using string_type = std::string;
  It first{};
  It second{};
  bool matched = false;

  long length() const { return matched ? second - first : 0; }
  std::string str() const { return matched ? std::string(first, second) : std::string(); }
  operator std::string() const { return str(); }
  int compare(const sub_match& other) const { return str().compare(other.str()); }
  int compare(const std::string& other) const { return str().compare(other); }
  int compare(const char* other) const { return str().compare(other); }
};
using ssub_match = sub_match<std::string::const_iterator>;
using csub_match = sub_match<const char*>;

template <class It>
bool operator==(const sub_match<It>& a, const sub_match<It>& b) { return a.compare(b) == 0; }
template <class It>
bool operator==(const sub_match<It>& a, const std::string& b) { return a.compare(b) == 0; }
template <class It>
bool operator==(const sub_match<It>& a, const char* b) { return a.compare(b) == 0; }
template <class It>
auto operator<=>(const sub_match<It>& a, const sub_match<It>& b) { return a.compare(b) <=> 0; }
template <class It>
auto operator<=>(const sub_match<It>& a, const std::string& b) { return a.compare(b) <=> 0; }
template <class It>
auto operator<=>(const sub_match<It>& a, const char* b) { return a.compare(b) <=> 0; }
template <class It>
std::ostream& operator<<(std::ostream& os, const sub_match<It>& match) { return os << match.str(); }

template <class It>
class match_results {
  std::vector<sub_match<It>> __matches;
  sub_match<It> __prefix;
  sub_match<It> __suffix;
  sub_match<It> __unmatched;
  It __begin{};
  bool __ready = false;

public:
  using value_type = sub_match<It>;
  using const_reference = const value_type&;
  using reference = value_type&;
  using const_iterator = typename std::vector<sub_match<It>>::const_iterator;
  using iterator = const_iterator;
  using difference_type = long;
  using size_type = unsigned long;
  using char_type = char;
  using string_type = std::string;

  bool ready() const { return __ready; }
  size_type size() const { return __matches.size(); }
  bool empty() const { return __matches.empty(); }
  const_reference operator[](size_type n) const { return n < __matches.size() ? __matches[n] : __unmatched; }
  difference_type length(size_type n = 0) const { return (*this)[n].length(); }
  difference_type position(size_type n = 0) const { return (*this)[n].first - __begin; }
  std::string str(size_type n = 0) const { return (*this)[n].str(); }
  const_reference prefix() const { return __prefix; }
  const_reference suffix() const { return __suffix; }
  const_iterator begin() const { return __matches.cbegin(); }
  const_iterator end() const { return __matches.cend(); }
  const_iterator cbegin() const { return __matches.cbegin(); }
  const_iterator cend() const { return __matches.cend(); }
  void swap(match_results& other) { std::swap(*this, other); }

  std::string format(const std::string& format,
                     regex_constants::match_flag_type flags = regex_constants::format_default) const {
    if (flags & regex_constants::format_sed) std::__builtin_unsupported("std::regex_constants::format_sed");
    std::string result;
    for (size_type i = 0; i < format.size(); ++i) {
      char next = format[i] == '$' && i + 1 < format.size() ? format[i + 1] : '\0';
      if (next == '$') {
        result += '$';
      } else if (next == '&') {
        result += str(0);
      } else if (next == '\x60') {
        result += __prefix.str();
      } else if (next == '\'') {
        result += __suffix.str();
      } else if (next >= '0' && next <= '9') {
        size_type group = next - '0';
        if (i + 2 < format.size() && format[i + 2] >= '0' && format[i + 2] <= '9') {
          group = group * 10 + (format[i + 2] - '0');
          ++i;
        }
        result += str(group);
      } else {
        result += format[i];
        continue;
      }
      ++i;
    }
    return result;
  }

  void __fill(It begin, It end, It previous, const std::vector<long>& spans, bool found) {
    __begin = begin;
    __ready = true;
    __matches.clear();
    __unmatched.first = __unmatched.second = end;
    __prefix = __suffix = __unmatched;
    if (!found) return;
    for (size_type i = 0; i < spans.size(); i += 2) {
      sub_match<It> match = __unmatched;
      if (spans[i] >= 0) {
        match.first = begin + spans[i];
        match.second = begin + spans[i + 1];
        match.matched = true;
      }
      __matches.push_back(match);
    }
    __prefix.first = previous;
    __prefix.second = __matches[0].first;
    __prefix.matched = __prefix.first != __prefix.second;
    __suffix.first = __matches[0].second;
    __suffix.matched = __suffix.first != __suffix.second;
  }
};
using smatch = match_results<std::string::const_iterator>;
using cmatch = match_results<const char*>;

template <class It>
bool __regex_run(It first, It last, match_results<It>& match, const regex& pattern, bool whole,
                 regex_constants::match_flag_type flags) {
  std::vector<long> spans;
  bool found = pattern.__run(std::string(first, last), 0, whole, flags, spans);
  match.__fill(first, last, first, spans, found);
  return found;
}
inline bool __regex_test(const std::string& text, const regex& pattern, bool whole,
                         regex_constants::match_flag_type flags) {
  std::vector<long> spans;
  return pattern.__run(text, 0, whole, flags, spans);
}

${[
  ['regex_match', 'true'],
  ['regex_search', 'false'],
]
  .map(
    ([name, whole]) => `
template <class It>
bool ${name}(It first, It last, match_results<It>& match, const regex& pattern,
             regex_constants::match_flag_type flags = regex_constants::match_default) {
  return std::__regex_run(first, last, match, pattern, ${whole}, flags);
}
template <class It>
bool ${name}(It first, It last, const regex& pattern,
             regex_constants::match_flag_type flags = regex_constants::match_default) {
  return std::__regex_test(std::string(first, last), pattern, ${whole}, flags);
}
inline bool ${name}(const std::string& text, smatch& match, const regex& pattern,
                    regex_constants::match_flag_type flags = regex_constants::match_default) {
  return std::__regex_run(text.cbegin(), text.cend(), match, pattern, ${whole}, flags);
}
bool ${name}(const std::string&&, smatch&, const regex&,
             regex_constants::match_flag_type = regex_constants::match_default) = delete;
inline bool ${name}(const char* text, cmatch& match, const regex& pattern,
                    regex_constants::match_flag_type flags = regex_constants::match_default) {
  return std::__regex_run(text, text + std::strlen(text), match, pattern, ${whole}, flags);
}
inline bool ${name}(const std::string& text, const regex& pattern,
                    regex_constants::match_flag_type flags = regex_constants::match_default) {
  return std::__regex_test(text, pattern, ${whole}, flags);
}
inline bool ${name}(const char* text, const regex& pattern,
                    regex_constants::match_flag_type flags = regex_constants::match_default) {
  return std::__regex_test(text, pattern, ${whole}, flags);
}
`
  )
  .join('')}

template <class It>
class regex_iterator {
  It __first{};
  It __last{};
  const regex* __pattern = nullptr;
  regex_constants::match_flag_type __flags = regex_constants::match_default;
  std::string __text;
  match_results<It> __match;

  void __search(long start, long previous) {
    std::vector<long> spans;
    bool found = start <= static_cast<long>(__text.size()) && __pattern->__run(__text, start, false, __flags, spans);
    __match.__fill(__first, __last, __first + previous, spans, found);
    if (!found) __pattern = nullptr;
  }

public:
  using regex_type = regex;
  using value_type = match_results<It>;
  using difference_type = long;
  using pointer = const value_type*;
  using reference = const value_type&;
  using iterator_category = forward_iterator_tag;

  regex_iterator() {}
  regex_iterator(It first, It last, const regex& pattern,
                 regex_constants::match_flag_type flags = regex_constants::match_default)
      : __first(first), __last(last), __pattern(&pattern), __flags(flags), __text(first, last) {
    __search(0, 0);
  }
  regex_iterator(It, It, const regex&&, regex_constants::match_flag_type = regex_constants::match_default) = delete;
  bool operator==(const regex_iterator& other) const {
    if (!__pattern || !other.__pattern) return __pattern == other.__pattern;
    return __pattern == other.__pattern && __first == other.__first && __last == other.__last &&
           __match[0].first == other.__match[0].first && __match[0].second == other.__match[0].second;
  }
  reference operator*() const { return __match; }
  pointer operator->() const { return &__match; }
  regex_iterator& operator++() {
    long end = __match[0].second - __first;
    __search(__match.length() == 0 ? end + 1 : end, end);
    return *this;
  }
  regex_iterator operator++(int) {
    regex_iterator old(*this);
    ++*this;
    return old;
  }
};
using sregex_iterator = regex_iterator<std::string::const_iterator>;
using cregex_iterator = regex_iterator<const char*>;

template <class It>
class regex_token_iterator {
  regex_iterator<It> __position;
  std::vector<int> __submatches;
  unsigned long __index = 0;
  sub_match<It> __token;
  bool __ends = true;
  // The rest after the last match, which submatch -1 gives when it is not empty.
  sub_match<It> __rest;

  void __select() {
    if (__position != regex_iterator<It>()) {
      int submatch = __submatches[__index];
      __token = submatch == -1 ? __position->prefix() : (*__position)[submatch];
      __rest = __position->suffix();
      __ends = false;
      return;
    }
    __token = __rest;
    __rest = sub_match<It>();
    __ends = !__token.matched;
  }

public:
  using regex_type = regex;
  using value_type = sub_match<It>;
  using difference_type = long;
  using pointer = const value_type*;
  using reference = const value_type&;
  using iterator_category = forward_iterator_tag;

  regex_token_iterator() {}
  regex_token_iterator(It first, It last, const regex& pattern, int submatch = 0,
                       regex_constants::match_flag_type flags = regex_constants::match_default)
      : regex_token_iterator(first, last, pattern, std::vector<int>{submatch}, flags) {}
  regex_token_iterator(It first, It last, const regex& pattern, std::initializer_list<int> submatches,
                       regex_constants::match_flag_type flags = regex_constants::match_default)
      : regex_token_iterator(first, last, pattern, std::vector<int>(submatches), flags) {}
  regex_token_iterator(It first, It last, const regex& pattern, const std::vector<int>& submatches,
                       regex_constants::match_flag_type flags = regex_constants::match_default)
      : __position(first, last, pattern, flags), __submatches(submatches) {
    for (int submatch : submatches) {
      if (submatch != -1) continue;
      // Without a match, the whole text is the rest.
      __rest.first = first;
      __rest.second = last;
      __rest.matched = first != last;
    }
    bool matches = __position != regex_iterator<It>();
    __select();
    if (matches && !__takes_rest()) __rest = sub_match<It>();
  }
  regex_token_iterator(It, It, const regex&&, int = 0,
                       regex_constants::match_flag_type = regex_constants::match_default) = delete;
  bool operator==(const regex_token_iterator& other) const {
    if (__ends || other.__ends) return __ends == other.__ends;
    return __position == other.__position && __index == other.__index && __token.first == other.__token.first;
  }
  reference operator*() const { return __token; }
  pointer operator->() const { return &__token; }
  regex_token_iterator& operator++() {
    if (__position == regex_iterator<It>()) {
      __ends = true;
      return *this;
    }
    if (++__index == __submatches.size()) {
      __index = 0;
      ++__position;
    }
    __select();
    if (!__takes_rest()) __rest = sub_match<It>();
    return *this;
  }
  regex_token_iterator operator++(int) {
    regex_token_iterator old(*this);
    ++*this;
    return old;
  }

private:
  bool __takes_rest() const {
    for (int submatch : __submatches) {
      if (submatch == -1) return true;
    }
    return false;
  }
};
using sregex_token_iterator = regex_token_iterator<std::string::const_iterator>;
using cregex_token_iterator = regex_token_iterator<const char*>;

inline std::string regex_replace(const std::string& text, const regex& pattern, const std::string& format,
                                 regex_constants::match_flag_type flags = regex_constants::match_default) {
  std::string result;
  std::string::const_iterator rest = text.cbegin();
  bool copies = !(flags & regex_constants::format_no_copy);
  for (sregex_iterator it(text.cbegin(), text.cend(), pattern, flags), end; it != end; ++it) {
    if (copies) result += it->prefix().str();
    result += it->format(format, flags);
    rest = (*it)[0].second;
    if (flags & regex_constants::format_first_only) break;
  }
  if (copies) result.append(rest, text.cend());
  return result;
}
template <class Out, class It>
Out regex_replace(Out out, It first, It last, const regex& pattern, const std::string& format,
                  regex_constants::match_flag_type flags = regex_constants::match_default) {
  for (char c : std::regex_replace(std::string(first, last), pattern, format, flags)) *out++ = c;
  return out;
}
`,
};
