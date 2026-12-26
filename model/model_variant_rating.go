package model

import "strings"

// ModelVariantRoots 解析变体族：返回每个参与变体关系的模型名到家族根的映射。
// variant_of 的值是父模型名，链会一直追到没有 variant_of 的祖先；父模型缺失时
// 仍以该父名为根，使指向同一缺失父的变体仍归为一家。没有父的模型是自身的根。
// 如果出现环路（variant_of 指向自己或形成环），取环内名字字典序最小者为根，
// 保证结果稳定且不会无限追踪。没有变体关系的模型不在返回值里，调用方应按自身
// 作为独立家族处理。
func ModelVariantRoots(variantOf map[string]string) map[string]string {
	// 节点包括所有作为 key 的模型，以及作为父名出现的模型（哪怕父模型本身
	// 没有自己的 variant_of 记录）。
	parents := make(map[string]string, len(variantOf))
	nodes := make(map[string]struct{}, len(variantOf))
	for child, rawParent := range variantOf {
		nodes[child] = struct{}{}
		parent := strings.TrimSpace(rawParent)
		if parent == "" {
			continue
		}
		parents[child] = parent
		nodes[parent] = struct{}{}
	}

	roots := make(map[string]string, len(nodes))
	for node := range nodes {
		path := make([]string, 0, 4)
		seenAt := make(map[string]int, 4)
		current := node
		for {
			if index, ok := seenAt[current]; ok {
				// 环路没有真正的祖先：取环内字典序最小的名字作为稳定的家族根。
				root := path[index]
				for _, name := range path[index+1:] {
					root = min(root, name)
				}
				roots[node] = root
				break
			}
			seenAt[current] = len(path)
			path = append(path, current)
			parent, ok := parents[current]
			if !ok || parent == "" {
				roots[node] = current
				break
			}
			current = parent
		}
	}
	return roots
}

// VariantAwareScoreGrades 按变体家族去重后计算百分位档位。同一家族的模型只占
// 一个名额，代表分取家族内所有已评模型中的最高分；再用 MapScoreToRatingWith
// 按 percentiles 评出家族档位，并回填给该家族里每个有分的模型。没有分数的
// 成员（包括父模型缺失、父模型没有分数）不产生档位条目。没有分数的孤立模型
// 与普通模型一样各自占一个名额；分数相同沿用 PercentileRanks 的同分同名次规则。
func VariantAwareScoreGrades(scores map[string]float64, variantOf map[string]string, percentiles RatingPercentiles) map[string]string {
	if len(scores) == 0 {
		return map[string]string{}
	}
	roots := ModelVariantRoots(variantOf)
	familyOf := make(map[string]string, len(scores))
	familyScores := make(map[string]float64, len(scores))
	for name, score := range scores {
		root, ok := roots[name]
		if !ok {
			root = name
		}
		familyOf[name] = root
		if old, exists := familyScores[root]; !exists || score > old {
			familyScores[root] = score
		}
	}
	familyGrades := MapScoreToRatingWith(familyScores, percentiles)
	grades := make(map[string]string, len(scores))
	for name := range scores {
		grades[name] = familyGrades[familyOf[name]]
	}
	return grades
}
