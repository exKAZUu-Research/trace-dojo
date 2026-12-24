#include <algorithm>
#include <iostream>
#include <string>
#include <tuple>
#include <vector>

struct Student {
  std::string name;
  int grade;
  int score;
};

int main() {
  int a = 1, b = 2;
  std::cout << (std::tie(a) < std::tie(b)) << '\n';
  std::vector<Student> students{{"Ann", 2, 80}, {"Bob", 1, 90}, {"Cy", 2, 70}, {"Dee", 1, 90}};
  std::sort(students.begin(), students.end(), [](const Student& x, const Student& y) {
    return std::tie(x.grade, x.score, x.name) < std::tie(y.grade, y.score, y.name);
  });
  for (const auto& s : students) std::cout << s.name << ' ' << s.grade << ' ' << s.score << '\n';
  const std::tuple<int&> t(a);
  std::get<0>(t) = 5;
  std::cout << a << '\n';
}
