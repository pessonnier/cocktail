#pragma once
#include <cstring>
namespace cocktail {
inline bool validIllustration(const char* value) { if (!value) return false;
  if (std::strcmp(value, "cola-mint") == 0) return true;
  if (std::strcmp(value, "highball") == 0) return true;
  if (std::strcmp(value, "collins") == 0) return true;
  if (std::strcmp(value, "lowball") == 0) return true;
  if (std::strcmp(value, "martini") == 0) return true;
  if (std::strcmp(value, "coupe") == 0) return true;
  if (std::strcmp(value, "margarita") == 0) return true;
  if (std::strcmp(value, "hurricane") == 0) return true;
  if (std::strcmp(value, "wine") == 0) return true;
  if (std::strcmp(value, "flute") == 0) return true;
  if (std::strcmp(value, "mule") == 0) return true;
  if (std::strcmp(value, "tiki") == 0) return true;
  if (std::strcmp(value, "smoothie") == 0) return true;
  if (std::strcmp(value, "shot") == 0) return true;
  if (std::strcmp(value, "carafe") == 0) return true;
  if (std::strcmp(value, "pint") == 0) return true;
  if (std::strcmp(value, "coffee") == 0) return true;
  if (std::strcmp(value, "bubble-tea") == 0) return true;
  if (std::strcmp(value, "coconut") == 0) return true;
  if (std::strcmp(value, "mason-jar") == 0) return true;
  if (std::strcmp(value, "frozen") == 0) return true;
  if (std::strcmp(value, "tea") == 0) return true;
  if (std::strcmp(value, "berry") == 0) return true;
  if (std::strcmp(value, "layered") == 0) return true;
  if (std::strcmp(value, "punch") == 0) return true;
  if (std::strcmp(value, "bottle") == 0) return true;
  if (std::strcmp(value, "lemon-soda") == 0) return true;
  if (std::strcmp(value, "chocolate") == 0) return true;
  return false;
}
inline const char* defaultIllustrationFor(const char* recipeId) {
  if (recipeId && std::strcmp(recipeId, "java") == 0) return "highball";
  if (recipeId && std::strcmp(recipeId, "python") == 0) return "coupe";
  if (recipeId && std::strcmp(recipeId, "ruby") == 0) return "wine";
  if (recipeId && std::strcmp(recipeId, "cpp") == 0) return "collins";
  if (recipeId && std::strcmp(recipeId, "python-colada") == 0) return "cola-mint";
  if (recipeId && std::strcmp(recipeId, "gin-tonic") == 0) return "wine";
  if (recipeId && std::strcmp(recipeId, "vodka-orange") == 0) return "highball";
  if (recipeId && std::strcmp(recipeId, "tequila-sunrise") == 0) return "hurricane";
  if (recipeId && std::strcmp(recipeId, "cuba-libre") == 0) return "lowball";
  if (recipeId && std::strcmp(recipeId, "whisky-cola") == 0) return "lowball";
  if (recipeId && std::strcmp(recipeId, "dark-stormy") == 0) return "mule";
  if (recipeId && std::strcmp(recipeId, "moscow-mule") == 0) return "mule";
  if (recipeId && std::strcmp(recipeId, "paloma") == 0) return "highball";
  if (recipeId && std::strcmp(recipeId, "negroni") == 0) return "lowball";
  if (recipeId && std::strcmp(recipeId, "americano") == 0) return "lowball";
  if (recipeId && std::strcmp(recipeId, "dry-martini") == 0) return "martini";
  if (recipeId && std::strcmp(recipeId, "manhattan") == 0) return "coupe";
  if (recipeId && std::strcmp(recipeId, "daiquiri") == 0) return "coupe";
  if (recipeId && std::strcmp(recipeId, "margarita") == 0) return "margarita";
  if (recipeId && std::strcmp(recipeId, "sidecar") == 0) return "coupe";
  if (recipeId && std::strcmp(recipeId, "cosmopolitan") == 0) return "martini";
  if (recipeId && std::strcmp(recipeId, "white-lady") == 0) return "martini";
  if (recipeId && std::strcmp(recipeId, "gimlet") == 0) return "coupe";
  if (recipeId && std::strcmp(recipeId, "tom-collins") == 0) return "collins";
  if (recipeId && std::strcmp(recipeId, "whisky-sour") == 0) return "lowball";
  if (recipeId && std::strcmp(recipeId, "pina-colada") == 0) return "hurricane";
  if (recipeId && std::strcmp(recipeId, "aperol-spritz") == 0) return "wine";
  if (recipeId && std::strcmp(recipeId, "kir") == 0) return "flute";
  if (recipeId && std::strcmp(recipeId, "black-russian") == 0) return "lowball";
  if (recipeId && std::strcmp(recipeId, "white-russian") == 0) return "lowball";
  if (recipeId && std::strcmp(recipeId, "espresso-martini") == 0) return "martini";
  if (recipeId && std::strcmp(recipeId, "virgin-sunrise") == 0) return "hurricane";
  if (recipeId && std::strcmp(recipeId, "shirley-temple") == 0) return "collins";
  if (recipeId && std::strcmp(recipeId, "roy-rogers") == 0) return "pint";
  if (recipeId && std::strcmp(recipeId, "virgin-colada") == 0) return "smoothie";
  if (recipeId && std::strcmp(recipeId, "citronnade") == 0) return "carafe";
  if (recipeId && std::strcmp(recipeId, "diabolo-menthe") == 0) return "highball";
  return "highball";
}
}
