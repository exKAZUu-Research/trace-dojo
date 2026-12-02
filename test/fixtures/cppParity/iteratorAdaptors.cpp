#include <algorithm>
#include <deque>
#include <iostream>
#include <iterator>
#include <list>
#include <map>
#include <numeric>
#include <random>
#include <set>
#include <sstream>
#include <string>
#include <vector>

int main() {
  std::vector<int> v{1, 2, 2, 3};
  std::copy(v.begin(), v.end(), std::ostream_iterator<int>(std::cout, " "));
  std::cout << "\n";
  std::copy_if(v.begin(), v.end(), std::ostream_iterator<int>(std::cout), [](int x) { return x > 1; });
  std::cout << "\n";
  std::unique_copy(v.begin(), v.end(), std::ostream_iterator<int>(std::cout, ","));
  std::cout << "\n";
  std::partial_sum(v.begin(), v.end(), std::ostream_iterator<int>(std::cout, " "));
  std::cout << "\n";
  int next = 0;
  std::generate_n(std::ostream_iterator<int>(std::cout, ";"), 3, [&next] { return next++; });
  std::cout << "\n";
  std::ostringstream text;
  std::copy(v.begin(), v.end(), std::ostream_iterator<double>(text, "-"));
  std::cout << text.str() << "\n";
  std::ostream_iterator<std::string> out(std::cout, "|");
  *out = "a";
  *out++ = "b";
  out = "c";
  std::cout << "\n";

  std::set<int> a{1, 3, 5, 7}, b{3, 4, 5}, both, either;
  std::set_intersection(a.begin(), a.end(), b.begin(), b.end(), std::inserter(both, both.begin()));
  std::set_union(a.begin(), a.end(), b.begin(), b.end(), std::inserter(either, either.end()));
  std::cout << both.size() << " " << either.size() << "\n";
  std::merge(a.begin(), a.end(), b.begin(), b.end(), std::ostream_iterator<int>(std::cout, " "));
  std::cout << "\n";
  std::vector<int> middle{8, 9};
  std::copy(v.begin(), v.end(), std::inserter(middle, middle.begin() + 1));
  std::list<int> reversed;
  std::copy(v.begin(), v.end(), std::front_inserter(reversed));
  std::deque<int> tens;
  std::transform(v.begin(), v.end(), std::front_inserter(tens), [](int x) { return x * 10; });
  for (int x : middle) std::cout << x;
  std::cout << " ";
  for (int x : reversed) std::cout << x;
  std::cout << " ";
  for (int x : tens) std::cout << x << ",";
  std::cout << "\n";

  std::istringstream numbers("4 5 6 x 7");
  std::vector<int> read{std::istream_iterator<int>(numbers), std::istream_iterator<int>()};
  std::cout << read.size() << " " << read.back() << "\n";
  std::istringstream sum("1 2 3 4");
  std::cout << std::accumulate(std::istream_iterator<int>(sum), std::istream_iterator<int>(), 0) << "\n";
  std::istringstream words("hello world foo");
  std::vector<std::string> list;
  std::copy(std::istream_iterator<std::string>(words), std::istream_iterator<std::string>(), std::back_inserter(list));
  std::cout << list.size() << list[1] << "\n";
  std::istringstream few("9 8 7");
  std::copy_n(std::istream_iterator<int>(few), 2, std::ostream_iterator<int>(std::cout, "/"));
  std::cout << "\n";
  std::istringstream odd("1 2 3 4 5");
  std::cout << std::count_if(std::istream_iterator<int>(odd), std::istream_iterator<int>(), [](int x) { return x % 2; })
            << "\n";
  std::istringstream one("8");
  std::istream_iterator<int> it(one), end;
  std::cout << (it == end) << *it;
  ++it;
  std::cout << (it == end) << (it != end) << "\n";
  std::istringstream all("3 1 3"), unique("3 1 3"), again("7 8");
  std::vector<int> whole(std::istream_iterator<int>(all), {});
  std::set<int> distinct(std::istream_iterator<int>(unique), {});
  whole.assign(std::istream_iterator<int>(again), {});
  std::cout << whole.size() << whole[1] << distinct.size() << "\n";
  std::istringstream counted("the quick brown fox"), stepped("4 5 6 7");
  std::cout << std::distance(std::istream_iterator<std::string>(counted), std::istream_iterator<std::string>());
  std::istream_iterator<int> step(stepped);
  std::advance(step, 1);
  std::cout << *step << *std::next(step, 2) << "\n";

  std::vector<std::string> from{"aa", "bb", "cc"};
  std::vector<std::string> moved(std::make_move_iterator(from.data()), std::make_move_iterator(from.data() + from.size()));
  std::cout << moved[2] << "[" << from[0] << "]" << from.size() << "\n";
  std::vector<std::string> source{"p", "q"}, target{"z"};
  target.insert(target.begin(), std::make_move_iterator(source.data()), std::make_move_iterator(source.data() + 2));
  std::copy(std::make_move_iterator(target.data()), std::make_move_iterator(target.data() + target.size()),
            std::ostream_iterator<std::string>(std::cout, " "));
  std::cout << "[" << source[0] << "]\n";
  std::move_iterator<int*> m(v.data());
  std::cout << *m << m[3] << *(m + 1) << (std::make_move_iterator(v.data() + 4) - m) << "\n";
  std::cout << std::distance(m, std::make_move_iterator(v.data() + 4)) << *std::next(m) << *std::prev(m + 2) << "\n";
  std::copy(std::make_reverse_iterator(v.data() + 4), std::make_reverse_iterator(v.data()),
            std::ostream_iterator<int>(std::cout, " "));
  std::cout << "\n";
  std::vector<int> appended;
  auto appender = std::back_inserter(appended);
  *appender++ = 1;
  *++appender = 2;
  *std::back_inserter(appended) = 3;
  ++appender = std::back_inserter(appended);
  *appender = 4;
  for (int x : appended) std::cout << x;
  std::cout << "\n";
  std::vector<std::pair<int, char>> pairs{{2, 'b'}, {1, 'a'}};
  std::map<int, char> byKey;
  std::copy(pairs.begin(), pairs.end(), std::inserter(byKey, byKey.end()));
  std::cout << byKey.size() << byKey.begin()->second << "\n";
  std::vector<int> fromTemporary;
  std::back_inserter(fromTemporary) = 1;
  std::back_inserter(fromTemporary) = std::back_inserter(fromTemporary);
  std::cout << fromTemporary.size() << fromTemporary[0] << "\n";
  std::vector<int> population{1, 2, 3, 4, 5, 6, 7, 8};
  std::mt19937 engine(7);
  std::sample(population.begin(), population.end(), std::ostream_iterator<int>(std::cout, " "), 3, engine);
  std::move(population.begin(), population.begin() + 2, std::ostream_iterator<int>(std::cout, " "));
  std::cout << "\n";
}
